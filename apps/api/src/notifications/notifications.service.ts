import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient } from "./evolution.client";

const MAX_ATTEMPTS = 5;
const SENDING_LEASE_MS = 2 * 60_000;
/** Intervalo crescente entre tentativas: 1min, 5min, 15min, 1h, 4h. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 240];

export type EnqueueInput = {
  template: string;
  destination: string;
  body: string;
  relatedType?: string;
  relatedId?: string;
  dedupeKey?: string;
};

export type PaymentConfirmedCharge = {
  id: string;
  buyerName: string;
  amountCents: number;
  method: string;
  externalReference: string;
  description: string | null;
};

type DbClient = PrismaClient | Prisma.TransactionClient;

const DEFAULT_PAYMENT_TEMPLATE =
  "Pagamento confirmado: {{nome}} pagou {{plano}} ({{valor}}) via {{forma}}. Protocolo {{protocolo}}.";

const DEFAULT_LESSON_SCHEDULED_TEMPLATE =
  "Aula agendada na Destak: {{data}} às {{hora}} com {{instrutor}}.";

const DEFAULT_LESSON_CANCELED_TEMPLATE =
  "Aula de {{data}} às {{hora}} foi cancelada. Motivo: {{motivo}}. Fale com a autoescola para remarcar.";

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly evolution = new EvolutionClient();

  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient | null {
    return this.prisma.db;
  }

  /** Destino das notificacoes da escola, configurado pelo admin. */
  private async schoolWhatsapp(db: DbClient | null = this.db()): Promise<string | null> {
    if (!db) return null;

    const row = await db.siteSetting.findUnique({ where: { key: "school.whatsapp" } });
    const value = row?.value;

    if (typeof value !== "string") return null;

    const digits = value.replace(/\D/g, "");
    return digits.length >= 12 ? digits : null;
  }

  /** Enfileira evento de aula para o aluno, se ele tiver dado consentimento. */
  async enqueueLessonEvent(
    student: { phone: string; consentWhatsapp: boolean },
    template: string,
    vars: Record<string, string>,
    lessonId: string,
  ): Promise<void> {
    if (!student.consentWhatsapp) {
      const db = this.db();
      if (db) {
        await db.notificationLog.create({
          data: {
            channel: "WHATSAPP",
            template,
            destination: student.phone,
            body: "",
            status: "SKIPPED",
            error: "aluno não deu consentimento para WhatsApp",
            relatedType: "Lesson",
            relatedId: lessonId,
          },
        });
      }
      return;
    }

    const digits = student.phone.replace(/\D/g, "");
    if (digits.length < 12) return;

    const body = this.renderTemplate(await this.templateFor(template), vars);

    await this.enqueue({ template, destination: digits, body, relatedType: "Lesson", relatedId: lessonId });
  }

  private async templateFor(key: string): Promise<string> {
    const defaults: Record<string, string> = {
      LESSON_SCHEDULED: DEFAULT_LESSON_SCHEDULED_TEMPLATE,
      LESSON_CANCELED: DEFAULT_LESSON_CANCELED_TEMPLATE,
      PAYMENT_CONFIRMED: DEFAULT_PAYMENT_TEMPLATE,
    };

    const db = this.db();
    if (!db) return defaults[key] ?? "";

    const row = await db.siteSetting.findUnique({
      where: { key: `notify.${key.toLowerCase()}` },
    });

    return typeof row?.value === "string" && row.value.trim() ? row.value : (defaults[key] ?? "");
  }

  /** Aplica o nome da instancia vinda do painel (setting evolution.instance). */
  useInstance(name: string | null): void {
    this.evolution.setInstanceName(name);
  }

  async paymentTemplate(db: DbClient | null = this.db()): Promise<string> {
    if (!db) return DEFAULT_PAYMENT_TEMPLATE;

    const row = await db.siteSetting.findUnique({
      where: { key: "school.whatsappTemplate" },
    });

    return typeof row?.value === "string" && row.value.trim()
      ? row.value
      : DEFAULT_PAYMENT_TEMPLATE;
  }

  /** Substitui {{variaveis}}; variavel desconhecida fica literal e avisa no log. */
  renderTemplate(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
      if (key in vars) return vars[key] as string;
      this.logger.warn(`Variável desconhecida no template de notificação: ${key}`);
      return match;
    });
  }

  async enqueue(input: EnqueueInput, database?: DbClient): Promise<void> {
    const db = database ?? this.db();
    if (!db) return;

    await db.notificationLog.create({
      data: {
        channel: "WHATSAPP",
        template: input.template,
        destination: input.destination,
        body: input.body,
        status: "QUEUED",
        relatedType: input.relatedType ?? null,
        relatedId: input.relatedId ?? null,
        dedupeKey: input.dedupeKey ?? null,
      },
    });
  }

  /** Enfileira uma unica vez o aviso de pagamento, opcionalmente na transacao do webhook. */
  async enqueuePaymentConfirmed(
    charge: PaymentConfirmedCharge,
    database?: DbClient,
  ): Promise<void> {
    const db = database ?? this.db();
    if (!db) return;

    const dedupeKey = `payment-confirmed:${charge.id}`;

    try {
      const destination = await this.schoolWhatsapp(db);

      if (!destination) {
        await db.notificationLog.create({
          data: {
            channel: "WHATSAPP",
            template: "PAYMENT_CONFIRMED",
            destination: "",
            body: "",
            status: "SKIPPED",
            error: "school.whatsapp não configurado no painel",
            relatedType: "Charge",
            relatedId: charge.id,
            dedupeKey,
          },
        });
        return;
      }

      const template = await this.paymentTemplate(db);
      const body = this.renderTemplate(template, {
        nome: charge.buyerName,
        plano: charge.description ?? "Plano",
        valor: `R$ ${(charge.amountCents / 100).toFixed(2).replace(".", ",")}`,
        forma: charge.method,
        protocolo: charge.externalReference,
      });

      await this.enqueue(
        {
          template: "PAYMENT_CONFIRMED",
          destination,
          body,
          relatedType: "Charge",
          relatedId: charge.id,
          dedupeKey,
        },
        db,
      );
    } catch (error) {
      // Outro evento PAID ja gravou o mesmo efeito; isso nao e falha do webhook.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return;
      }
      throw error;
    }
  }

  /** Envia as pendentes pelo cron ou pela acao manual do admin. */
  async processPending(now: Date = new Date()): Promise<number> {
    const db = this.db();
    if (!db) return 0;

    // Producao nunca pode transformar falta de configuracao em envio "simulado".
    if (process.env.NODE_ENV === "production" && this.evolution.isSimulated()) {
      throw new ServiceUnavailableException(
        "WhatsApp não configurado neste ambiente (EVOLUTION_BASE_URL/EVOLUTION_API_KEY)",
      );
    }

    const staleBefore = new Date(now.getTime() - SENDING_LEASE_MS);
    const due = await db.notificationLog.findMany({
      where: {
        attempts: { lt: MAX_ATTEMPTS },
        OR: [
          { status: "QUEUED", nextAttemptAt: { lte: now } },
          { status: "FAILED", nextAttemptAt: { lte: now } },
          { status: "SENDING", sendingAt: { lt: staleBefore } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    });

    let sent = 0;

    for (const item of due) {
      // Aquisicao atomica: somente o worker que mudar o estado atual envia.
      const claim = await db.notificationLog.updateMany({
        where: {
          id: item.id,
          status: item.status,
          attempts: item.attempts,
          ...(item.status === "SENDING"
            ? { sendingAt: item.sendingAt }
            : { nextAttemptAt: item.nextAttemptAt }),
        },
        data: {
          status: "SENDING",
          attempts: { increment: 1 },
          sendingAt: now,
        },
      });

      if (claim.count !== 1) continue;

      if (this.evolution.isSimulated()) {
        await db.notificationLog.update({
          where: { id: item.id },
          data: {
            status: "SENT",
            sentAt: now,
            sendingAt: null,
            error: "SIMULATED",
          },
        });
        sent += 1;
        continue;
      }

      try {
        await this.evolution.sendText(item.destination, item.body);
        await db.notificationLog.update({
          where: { id: item.id },
          data: { status: "SENT", sentAt: now, sendingAt: null, error: null },
        });
        sent += 1;
      } catch (error) {
        const attempts = item.attempts + 1;
        const backoffMinutes = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];

        await db.notificationLog.update({
          where: { id: item.id },
          data: {
            status: attempts >= MAX_ATTEMPTS ? "FAILED" : "QUEUED",
            sendingAt: null,
            nextAttemptAt: new Date(now.getTime() + (backoffMinutes ?? 240) * 60_000),
            error: error instanceof Error ? error.message.slice(0, 300) : "Erro desconhecido",
          },
        });

        this.logger.warn(
          `Falha ao enviar notificação ${item.id} (tentativa ${attempts}): ${error instanceof Error ? error.message : error}`,
        );
      }
    }

    return sent;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async flushQueue(): Promise<void> {
    if (!this.prisma.db) return;

    try {
      const sent = await this.processPending();
      if (sent > 0) this.logger.log(`${sent} notificação(ões) enviada(s).`);
    } catch {
      this.logger.error("Falha ao processar fila de notificações.");
    }
  }

  async connectionStatus(): Promise<{ configured: boolean; simulated: boolean; state: string | null }> {
    // instancia pode vir do painel (setting evolution.instance) — sincroniza o client
    const db = this.db();
    if (db) {
      const row = await db.siteSetting.findUnique({ where: { key: "evolution.instance" } });
      if (typeof row?.value === "string" && row.value.trim()) {
        this.evolution.setInstanceName(row.value);
      }
    }

    if (this.evolution.isSimulated()) {
      return { configured: false, simulated: true, state: null };
    }

    try {
      const state = await this.evolution.connectionState();
      return { configured: true, simulated: false, state: state.state };
    } catch (error) {
      return {
        configured: true,
        simulated: false,
        state: error instanceof Error ? `erro: ${error.message}` : "erro",
      };
    }
  }

  async list(limit = 100) {
    const db = this.db();
    if (!db) return [];

    return db.notificationLog.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        template: true,
        destination: true,
        body: true,
        status: true,
        attempts: true,
        error: true,
        relatedType: true,
        relatedId: true,
        createdAt: true,
        sentAt: true,
      },
    });
  }

  async retry(id: string): Promise<void> {
    const db = this.db();
    if (!db) return;

    await db.notificationLog.update({
      where: { id },
      data: { status: "QUEUED", nextAttemptAt: new Date(), error: null },
    });
  }
}
