import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient, normalizePhoneBR } from "./evolution.client";

const MAX_ATTEMPTS = 5;
/** Lease de envio: um SENDING mais velho que isso é considerado abandonado e pode ser retomado. */
const SENDING_LEASE_MS = 2 * 60_000;
/** Intervalo crescente entre tentativas: 1min, 5min, 15min, 1h, 4h. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 240];

export type EnqueueInput = {
  template: string;
  destination: string;
  body: string;
  relatedType?: string;
  relatedId?: string | undefined;
  dedupeKey?: string;
};

/**
 * Campos de Charge usados na mensagem de pagamento confirmado.
 * Tudo fora do `id` é opcional: o webhook pode passar a linha parcial
 * do select e os testes passam um objeto mínimo.
 */
export type PaymentConfirmedCharge = {
  id: string;
  buyerName?: string | null;
  buyerCpf?: string | null;
  buyerPhone?: string | null;
  buyerEmail?: string | null;
  buyerBirthDate?: Date | string | null;
  buyerAddress?: string | null;
  buyerAddressNumber?: string | null;
  buyerAddressComplement?: string | null;
  buyerProvince?: string | null;
  buyerPostalCode?: string | null;
  buyerCity?: string | null;
  buyerState?: string | null;
  amountCents?: number | null;
  method?: string | null;
  externalReference?: string | null;
  description?: string | null;
  installments?: number | null;
  paidAt?: Date | string | null;
};

type DbClient = PrismaClient | Prisma.TransactionClient;

const PAYMENT_CONFIRMED_TEMPLATE =
  "✅ *Pagamento Confirmado*\n\n" +
  "👤 *Cliente:* {{nome}}\n" +
  "💰 *Valor:* {{valor}}\n" +
  "💳 *Forma:* {{forma}}\n" +
  "📱 *Telefone:* {{telefone}}\n" +
  "📄 *CPF:* {{cpf}}\n" +
  "🎂 *Nascimento:* {{nascimento}}\n" +
  "📍 *Endereço:* {{endereco}}\n\n" +
  "📄 *Referência:* {{protocolo}}\n" +
  "📅 *Data:* {{data}}";

/** Template enviado ao ALUNO (dono do telefone) quando há consentimento de WhatsApp. Editável via SiteSetting "notify.payment_confirmed_aluno". */
export const PAYMENT_CONFIRMED_STUDENT_TEMPLATE =
  "✅ *Pagamento confirmado — Autoescola Destak*\n\n" +
  "Olá, {{nome}}! Recebemos seu pagamento de {{valor}} ({{forma}}) em {{data}}.\n" +
  "Protocolo: {{protocolo}}\n\n" +
  "🔑 Seu link de acesso (vale 24 horas):\n{{link}}\n\n" +
  "Se o link expirar, fale com a autoescola para gerar um novo.";

const DEFAULT_LESSON_SCHEDULED_TEMPLATE =
  "Aula agendada na Destak: {{data}} às {{hora}} com {{instrutor}}.";

const DEFAULT_LESSON_CANCELED_TEMPLATE =
  "Aula de {{data}} às {{hora}} foi cancelada. Motivo: {{motivo}}. Fale com a autoescola para remarcar.";

export function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("55")) {
    return `+${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 12 && digits.startsWith("55")) {
    return `+${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

export function formatCPF(cpf: string): string {
  const digits = cpf.replace(/\D/g, "");
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  return cpf;
}

export function formatDateBR(date: Date | string | null): string {
  if (!date) return "—";
  // Data pura (yyyy-mm-dd) não tem hora: formatar as partes direto evita que a
  // conversão para America/Sao_Paulo recue um dia (timezone UTC-3).
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [year, month, day] = date.split("-");
    return `${day}/${month}/${year}`;
  }
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export function formatDateTimeBR(date: Date | string | null): string {
  if (!date) return "—";
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export function formatAddress(
  street: string | null,
  number: string | null,
  complement: string | null,
  province: string | null,
  city: string | null,
  state: string | null,
  postalCode: string | null,
): string {
  const parts = [street, number, complement, province, city, state, postalCode].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  return parts.length > 0 ? parts.join(" ") : "—";
}

export function formatCurrency(cents: number): string {
  return `R$ ${(cents / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatInstallments(method: string, installments: number): string {
  if (installments <= 1) return method;
  const label =
    method === "PIX" ? "Pix" : method === "BOLETO" ? "Boleto" : method === "CREDIT_CARD" ? "Cartão" : method;
  return `${label} em ${installments}x`;
}

/**
 * Outbox de WhatsApp.
 *
 * Todo aviso é gravado em NotificationLog (QUEUED) e enviado por um worker
 * com aquisição atômica (updateMany condicional). Assim o fluxo principal
 * (webhook/aulas) nunca bloqueia no gateway e nenhuma mensagem é perdida
 * em caso de queda do Evolution.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly evolution = new EvolutionClient();

  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient | null {
    return this.prisma.db;
  }

  /**
   * Enfileira o aviso de aula (agendada/cancelada) para o aluno.
   * Respeita o consentimento de WhatsApp (BR-011) e nunca lança.
   */
  async enqueueLessonEvent(
    student: { phone?: string | null; consentWhatsapp?: boolean | null },
    event: string,
    vars: Record<string, string>,
    lessonId?: string,
  ): Promise<void> {
    if (!student.consentWhatsapp) return;

    const digits = normalizePhoneBR(student.phone ?? "");
    if (!digits) return;

    const template = await this.templateFor(event);
    const body = this.renderTemplate(template, vars);

    await this.enqueue({ template: event, destination: digits, body, relatedType: "Lesson", relatedId: lessonId });
  }

  /**
   * Enfileira a mensagem de pagamento confirmado:
   *  - sempre para o WhatsApp da escola (dossiê completo, dedupeKey :school);
   *  - e para o telefone do aluno (confirmação + link) SOMENTE se houver
   *    consentimento de WhatsApp registrado (LGPD), dedupeKey :aluno.
   */
  async enqueuePaymentConfirmed(
    charge: PaymentConfirmedCharge,
    database?: DbClient,
    options?: {
      accessUrl?: string | null;
      student?: { phone?: string | null; consentWhatsapp?: boolean | null } | null;
    },
  ): Promise<void> {
    const db = database ?? this.db();
    const destination = await this.schoolWhatsapp(db);
    if (!destination) {
      this.logger.warn(
        `WhatsApp da escola ausente (siteSetting "school.whatsapp"); aviso do pagamento ${charge.id} não enfileirado.`,
      );
      return;
    }

    const template = await this.templateFor("PAYMENT_CONFIRMED", db);
    const body = this.renderTemplate(template, {
      nome: charge.buyerName ?? "—",
      valor: formatCurrency(charge.amountCents ?? 0),
      forma: formatInstallments(charge.method ?? "PIX", charge.installments ?? 1),
      telefone: charge.buyerPhone ? formatPhoneDisplay(charge.buyerPhone) : "—",
      cpf: charge.buyerCpf ? formatCPF(charge.buyerCpf) : "—",
      nascimento: charge.buyerBirthDate ? formatDateBR(charge.buyerBirthDate) : "—",
      endereco: formatAddress(
        charge.buyerAddress ?? null,
        charge.buyerAddressNumber ?? null,
        charge.buyerAddressComplement ?? null,
        charge.buyerProvince ?? null,
        charge.buyerCity ?? null,
        charge.buyerState ?? null,
        charge.buyerPostalCode ?? null,
      ),
      protocolo: charge.externalReference ?? charge.id,
      data: formatDateBR(charge.paidAt ?? new Date()),
    });

    await this.enqueue(
      {
        template: "PAYMENT_CONFIRMED",
        destination,
        body,
        relatedType: "Charge",
        relatedId: charge.id,
        dedupeKey: `payment-confirmed:${charge.id}:school`,
      },
      database,
    );

    // Mensagem ao aluno: exige consentimento + telefone válido.
    const student = options?.student;
    if (!student?.consentWhatsapp) return;
    const studentPhone = normalizePhoneBR(student.phone ?? "");
    if (!studentPhone) return;

    const studentTemplate = await this.templateFor("PAYMENT_CONFIRMED_ALUNO", db);
    const studentBody = this.renderTemplate(studentTemplate, {
      nome: charge.buyerName ?? "—",
      valor: formatCurrency(charge.amountCents ?? 0),
      forma: formatInstallments(charge.method ?? "PIX", charge.installments ?? 1),
      data: formatDateBR(charge.paidAt ?? new Date()),
      protocolo: charge.externalReference ?? charge.id,
      link: options?.accessUrl ?? "—",
    });

    await this.enqueue(
      {
        template: "PAYMENT_CONFIRMED_ALUNO",
        destination: studentPhone,
        body: studentBody,
        relatedType: "Charge",
        relatedId: charge.id,
        dedupeKey: `payment-confirmed:${charge.id}:aluno`,
      },
      database,
    );
  }

  /** Grava a notificação na fila (outbox). Duplicatas por dedupeKey são ignoradas. */
  async enqueue(input: EnqueueInput, database?: DbClient): Promise<void> {
    const db = database ?? this.db();
    if (!db) return;

    try {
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
    } catch (error) {
      // Deduplicação: P2002 = dedupeKey única já usada; aviso já enfileirado antes.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return;
      }
      throw error;
    }
  }

  /**
   * Worker da fila: adquire itens atômica e condicionalmente (CAS), envia via
   * Evolution e registra o resultado. Retorna quantos itens foram enviados.
   */
  async processPending(now: Date = new Date()): Promise<number> {
    if (process.env.NODE_ENV === "production" && this.evolution.isSimulated()) {
      throw new ServiceUnavailableException(
        "Evolution API não configurada (EVOLUTION_BASE_URL/EVOLUTION_API_KEY vazias)",
      );
    }

    const db = this.db();
    if (!db) return 0;

    const items = await db.notificationLog.findMany({
      where: {
        OR: [
          { status: "QUEUED", nextAttemptAt: { lte: now } },
          { status: "SENDING", sendingAt: { lt: new Date(now.getTime() - SENDING_LEASE_MS) } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    });

    let sent = 0;

    for (const item of items) {
      // Aquisição atômica: só o worker que acertar o CAS envia o item.
      const claimed = await db.notificationLog.updateMany({
        where: {
          id: item.id,
          status: item.status,
          attempts: item.attempts,
          ...(item.status === "SENDING" && item.sendingAt ? { sendingAt: item.sendingAt } : {}),
        },
        data: {
          status: "SENDING",
          sendingAt: now,
          attempts: { increment: 1 },
        },
      });

      if (claimed.count === 0) continue; // outro worker levou o item

      if (this.evolution.isSimulated()) {
        await db.notificationLog.update({
          where: { id: item.id },
          data: { status: "SENT", sentAt: now, sendingAt: null, error: "SIMULATED" },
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
        const failed = attempts >= MAX_ATTEMPTS;
        const backoffMinutes = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)] ?? 1;
        await db.notificationLog.update({
          where: { id: item.id },
          data: {
            status: failed ? "FAILED" : "QUEUED",
            sendingAt: null,
            nextAttemptAt: new Date(now.getTime() + backoffMinutes * 60_000),
            error: error instanceof Error ? error.message : String(error),
          },
        });
      }
    }

    return sent;
  }

  /** Ciclo periódico: drena a fila a cada minuto. Nunca lança. */
  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    try {
      const sent = await this.processPending();
      if (sent > 0) {
        this.logger.log(`WhatsApp: ${sent} notificação(ões) enviada(s).`);
      }
    } catch (error) {
      this.logger.warn(
        `Ciclo de envio WhatsApp falhou: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Template de um evento: valor do SiteSetting (notify.<evento>) ou o padrão embutido. */
  private async templateFor(key: string, db: DbClient | null = this.db()): Promise<string> {
    const defaults: Record<string, string> = {
      PAYMENT_CONFIRMED: PAYMENT_CONFIRMED_TEMPLATE,
      PAYMENT_CONFIRMED_ALUNO: PAYMENT_CONFIRMED_STUDENT_TEMPLATE,
      LESSON_SCHEDULED: DEFAULT_LESSON_SCHEDULED_TEMPLATE,
      LESSON_CANCELED: DEFAULT_LESSON_CANCELED_TEMPLATE,
    };

    if (!db) return defaults[key] ?? "";

    const row = await db.siteSetting.findUnique({
      where: { key: `notify.${key.toLowerCase()}` },
    });

    return typeof row?.value === "string" && row.value.trim() ? row.value : (defaults[key] ?? "");
  }

  /** Substitui {{var}}; variável desconhecida é mantida e registrada em log. */
  private renderTemplate(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (match: string, key: string): string => {
      if (!(key in vars)) {
        this.logger.warn(`Variável desconhecida no template de notificação: ${key}`);
        return match;
      }
      return vars[key] ?? match;
    });
  }

  /** WhatsApp da escola: SiteSetting "school.whatsapp" com DDI+DDD (>= 12 dígitos). */
  private async schoolWhatsapp(db: DbClient | null): Promise<string | null> {
    if (!db) return null;

    const row = await db.siteSetting.findUnique({ where: { key: "school.whatsapp" } });
    if (!row || typeof row.value !== "string") return null;

    const digits = row.value.replace(/\D/g, "");
    if (digits.length < 12) return null;

    return normalizePhoneBR(digits);
  }

  /** Aponta o client para a instância recém-criada no controller admin. */
  useInstance(instanceName: string): void {
    this.evolution.setInstanceName(instanceName);
  }

  /** Lista as últimas notificações (admin). */
  async list() {
    const db = this.db();
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");

    return db.notificationLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  /** Reenfileira uma notificação para nova tentativa imediata. */
  async retry(id: string): Promise<void> {
    const db = this.db();
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");

    await db.notificationLog.update({
      where: { id },
      data: {
        status: "QUEUED",
        attempts: 0,
        sendingAt: null,
        nextAttemptAt: new Date(),
        error: null,
      },
    });
  }

  /** Estado atual do client Evolution (admin). */
  connectionStatus() {
    return {
      configured: this.evolution.isConfigured(),
      simulated: this.evolution.isSimulated(),
      instanceName: this.evolution.instance,
    };
  }
}
