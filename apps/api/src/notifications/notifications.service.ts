import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient, normalizePhoneBR } from "./evolution.client";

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
  buyerCpf: string;
  buyerPhone: string;
  buyerEmail: string | null;
  buyerBirthDate: Date | null;
  buyerAddress: string | null;
  buyerAddressNumber: string | null;
  buyerAddressComplement: string | null;
  buyerProvince: string | null;
  buyerPostalCode: string | null;
  buyerCity: string | null;
  buyerState: string | null;
  amountCents: number;
  method: string;
  externalReference: string;
  description: string | null;
  installments: number;
};

type DbClient = PrismaClient | Prisma.TransactionClient;

const DEFAULT_PAYMENT_TEMPLATE =
  "Pagamento confirmado: {{nome}} pagou {{plano}} ({{valor}}) via {{forma}}. Protocolo {{protocolo}}.";

const DEFAULT_LESSON_SCHEDULED_TEMPLATE =
  "Aula agendada na Destak: {{data}} às {{hora}} com {{instrutor}}.";

const DEFAULT_LESSON_CANCELED_TEMPLATE =
  "Aula de {{data}} às {{hora}} foi cancelada. Motivo: {{motivo}}. Fale com a autoescola para remarcar.";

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

const DEFAULT_LESSON_SCHEDULED_TEMPLATE =
  "Aula agendada na Destak: {{data}} às {{hora}} com {{instrutor}}.";

const DEFAULT_LESSON_CANCELED_TEMPLATE =
  "Aula de {{data}} às {{hora}} foi cancelada. Motivo: {{motivo}}. Fale com a autoescola para remarcar.";

type DbClient = PrismaClient | Prisma.TransactionClient;

function formatPhoneDisplay(phone: string): string {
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

function formatCPF(cpf: string): string {
  const digits = cpf.replace(/\D/g, "");
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  return cpf;
}

function formatDateBR(date: Date | string | null): string {
  if (!date) return "—";
  const d = new Date(date);
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function formatDateTimeBR(date: Date | string | null): string {
  if (!date) return "—";
  const d = new Date(date);
  return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function formatAddress(
  address: string | null,
  number: string | null,
  complement: string | null,
  neighborhood: string | null,
  city: string | null,
  state: string | null,
  postalCode: string | null
): string {
  const parts = [];
  if (address) parts.push(address);
  if (number) parts.push(number);
  if (complement) parts.push(complement);
  if (neighborhood) parts.push(neighborhood);
  if (city) parts.push(city);
  if (state) parts.push(state);
  if (postalCode) parts.push(postalCode);
  return parts.join(" ").trim() || "—";
}

function formatCurrency(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;
}

function formatInstallments(method: string, installments: number): string {
  if (installments <= 1) return method;
  const labels: Record<string, string> = {
    PIX: "Pix",
    BOLETO: "Boleto",
    CREDIT_CARD: "Cartão",
  };
  const label = labels[method] || method;
  return `${label} em ${installments}x`;
}

@@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly evolution = new EvolutionClient();

  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient | null {
    return this.prisma.db;
  }

  /** Destino das notificacoes da escola, configurado pelo admin. */
  private async schoolWhatsapp(db: PrismaClient | null = this.db()): Promise<string | null> {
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

  private async templateFor(key: string, db: PrismaClient | null = this.db()): Promise<string> {
    const defaults: Record<string, string> = {
      LESSON_SCHEDULED: "Aula agendada na Destak: {{data}} às {{hora}} com {{instrutor}}.",
      LESSON_CANCELED: "Aula de {{data}} às {{hora}} foi cancelada. Motivo: {{motivo}}. Fale com a autoescola para remarcar.",
      PAYMENT_CONFIRMED:
        "✅ *Pagamento Confirmado*\n\n" +
        "👤 *Cliente:* {{nome}}\n" +
        "💰 *Valor:* {{valor}}\n" +
        "💳 *Forma:* {{forma}}\n" +
        "📱 *Telefone:* {{telefone}}\n" +
        "📄 *CPF:* {{cpf}}\n" +
        "🎂 *Nascimento:* {{nascimento}}\n" +
        "📍 *Endereço:* {{endereco}}\n\n" +
        "📄 *Referência:* {{protocolo}}\n" +
        "📅 *Data:* {{data}}",
    };

    const db = this.db();
    if (!db) return defaults[key] ?? "";

    const row = await db.siteSetting.findUnique({
      where: { key: `notify.${key.toLowerCase()}` },
    });

    return typeof row?.value === "string" && row.value.trim() ? row.value : (defaults[key] ?? "");
  }

  /** Substitui {{variaveis}}; variavel desconhecida fica literal e avisa no log. */
  renderTemplate(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
      if (key in vars) return vars[key] as string;
      this.logger.warn(`Variável desconhecida no template de notificação: ${key}`);
      return match;
    });
  }

  async enqueue(input: EnqueueInput, database?: PrismaClient | Prisma.TransactionClient): Promise<void> {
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
    charge: {
      id: string;
      buyerName: string;
      buyerCpf: string;
      buyerPhone: string;
      buyerEmail: string | null;
      buyerBirthDate: Date | null;
      buyerAddress: string | null;
      buyerAddressNumber: string | null;
      buyerAddressComplement: string | null;
      buyerProvince: string | null;
      buyerPostalCode: string | null;
      buyerCity: string | null;
      buyerState: string | null;
      amountCents: number;
      method: string;
      externalReference: string;
      description: string | null;
      installments: number;
    },
    database?: PrismaClient | Prisma.TransactionClient,
  ): Promise<void> {
    const db = database ?? this.db();
    if (!db) return;

    const normalizedPhone = normalizePhoneBR(charge.buyerPhone) ?? charge.buyerPhone.replace(/\D/g, "");
    const dedupeKey = `payment-notification:${charge.id}:${"PAYMENT_RECEIVED"}`;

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
            dedupeKey: `payment-notification:${charge.id}:${"PAYMENT_RECEIVED"}`,
          },
        });
        return;
      }

      const normalizedPhone = normalizePhoneBR(charge.buyerPhone) ?? charge.buyerPhone.replace(/\D/g, "");
      const formattedPhone = formatPhoneDisplay(normalizedPhone);
      const formattedCpf = formatCPF(charge.buyerCpf);
      const formattedDate = formatDateTimeBR(new Date());
      const formattedAddress = formatAddress(
        charge.buyerAddress,
        charge.buyerAddressNumber,
        charge.buyerAddressComplement,
        charge.buyerProvince,
        charge.buyerCity,
        charge.buyerState,
        charge.buyerPostalCode
      );
      const formattedValue = `R$ ${(charge.amountCents / 100).toFixed(2).replace(".", ",")}`;
      const formattedInstallments = charge.installments > 1
        ? `${charge.method === "CREDIT_CARD" ? "Cartão" : charge.method === "PIX" ? "Pix" : charge.method === "BOLETO" ? "Boleto" : charge.method} em ${charge.installments}x`
        : charge.method;

      const template = await this.paymentTemplate(db);
      const body = this.renderTemplate(template, {
        nome: charge.buyerName,
        plano: charge.description ?? "Plano",
        valor: `R$ ${(charge.amountCents / 100).toFixed(2).replace(".", ",")}",
        forma: charge.installments > 1
          ? `${charge.method === "CREDIT_CARD" ? "Cartão" : charge.method === "PIX" ? "Pix" : charge.method === "BOLETO" ? "Boleto" : charge.method} em ${charge.installments}x"
          : charge.method,
        telefone: formatPhoneDisplay(normalizePhoneBR(charge.buyerPhone) ?? charge.buyerPhone.replace(/\D/g, "")),
        cpf: formatCPF(charge.buyerCpf),
        nascimento: charge.buyerBirthDate ? charge.buyerBirthDate.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—",
        endereco: formatAddress(
          charge.buyerAddress,
          charge.buyerAddressNumber,
          charge.buyerAddressComplement,
          charge.buyerProvince,
          charge.buyerCity,
          charge.buyerState,
          charge.buyerPostalCode
        ),
        protocolo: charge.externalReference,
        data: new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      });

      const dedupeKey = `payment-notification:${charge.id}:${"PAYMENT_RECEIVED"}`;

      await this.enqueue(
        {
          template: "PAYMENT_CONFIRMED",
          destination: normalizePhoneBR(charge.buyerPhone) ?? charge.buyerPhone.replace(/\D/g, ""),
          body,
          relatedType: "Charge",
          relatedId: charge.id,
          dedupeKey,
        },
        database as PrismaClient | Prisma.TransactionClient,
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return;
      }
      throw error;
    }
  }
}