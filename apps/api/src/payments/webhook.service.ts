import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { ChargeStatus, PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PaymentProvisioningService } from "./payment-provisioning.service";
import { refundChargeStatus, transitionCharge } from "./charge-state";
import { sanitizeWebhookPayload, validateReceivedPayment } from "./webhook-payload";

type WebhookRefundItem = { id?: string; status?: string; value?: number };

type AsaasWebhookBody = {
  id?: string;
  event?: string;
  payment?: {
    id?: string;
    externalReference?: string | null;
    status?: string;
    value?: number;
    billingType?: string;
    refunds?: WebhookRefundItem[];
    additionalInfo?: { denialReason?: string };
    chargeback?: { status?: string; reason?: string };
  };
};

type ChargeForRefund = {
  id: string;
  status: ChargeStatus;
  amountCents: number;
};

type WebhookResult = { received: true; duplicate?: boolean; review?: boolean };

/**
 * Evento do Asaas -> situacao da cobranca.
 * Somente PAYMENT_RECEIVED confirma PAID (spec §6.1). CONFIRMED e
 * RECEIVED_IN_CASH nao movimentam dinheiro no sistema.
 */
const EVENT_TO_STATUS: Record<string, ChargeStatus> = {
  PAYMENT_RECEIVED: "PAID",
  PAYMENT_OVERDUE: "OVERDUE",
  PAYMENT_DELETED: "CANCELED",
  // Cancelamento do REGISTRO do boleto: cancela so em aberto/vencida (matriz).
  PAYMENT_BANK_SLIP_CANCELLED: "CANCELED",
  PAYMENT_REFUNDED: "REFUNDED",
};

/** Eventos que exigem conciliacao/reemissao manual, sem efeito financeiro. */
const REVIEW_EVENTS = new Set(["PAYMENT_CREDIT_CARD_CAPTURE_REFUSED"]);

/** Chargeback: registra risco/motivo sem mudar ChargeStatus, paidAt ou avisos. */
const CHARGEBACK_EVENTS: Record<string, string> = {
  PAYMENT_CHARGEBACK_REQUESTED: "REQUESTED",
  PAYMENT_CHARGEBACK_DISPUTE: "IN_DISPUTE",
  PAYMENT_AWAITING_CHARGEBACK_REVERSAL: "REVERSED",
};

/** Telemetria: evento fica PROCESSED sem exigir cobranca nem gerar efeito. */
const TELEMETRY_EVENTS = new Set(["PAYMENT_CONFIRMED"]);

/** Ciclo de estorno: nenhum deles passa pela maquina simples EVENT_TO_STATUS. */
const REFUND_EVENTS = new Set([
  "PAYMENT_REFUND_IN_PROGRESS",
  "PAYMENT_REFUNDED",
  "PAYMENT_PARTIALLY_REFUNDED",
  "PAYMENT_REFUND_DENIED",
]);

const FINAL_EVENT_STATES = new Set(["PROCESSED", "IGNORED", "UNMATCHED"]);
const RETRY_DELAY_MS = 60_000;

/**
 * Transações interativas contra o pooler remoto: o default de 5s do Prisma
 * estoura com RTT alto e aparece como P2028 ("Transaction not found") — a
 * transação fecha no meio e as queries seguintes falham (e o Postgres entra
 * em 25P02 "transaction aborted"). Provisioning + outbox dentro da mesma tx
 * precisam da folga.
 */
const TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 };

function assertWebhookBody(body: unknown): asserts body is AsaasWebhookBody {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("Payload de webhook inválido");
  }
}

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly provisioning: PaymentProvisioningService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) {
      // 503 faz o provedor tentar de novo; 200 aqui perderia o evento.
      throw new ServiceUnavailableException("Banco de dados indisponível");
    }
    return db;
  }

  isTokenValid(token: string | undefined): boolean {
    const expected = process.env.ASAAS_WEBHOOK_TOKEN;

    if (!expected) {
      this.logger.error("ASAAS_WEBHOOK_TOKEN ausente: webhook rejeitado.");
      return false;
    }

    return token === expected;
  }

  async handle(body: unknown): Promise<WebhookResult> {
    assertWebhookBody(body);

    const db = this.db();
    const eventId = body.id ?? `${body.event ?? "unknown"}:${body.payment?.id ?? "sem-pagamento"}`;

    try {
      await db.webhookEvent.create({
        data: {
          eventId,
          payload: sanitizeWebhookPayload(body),
          status: "RECEIVED",
        },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        throw error;
      }

      const existing = await db.webhookEvent.findUnique({
        where: { eventId },
        select: { status: true },
      });

      if (!existing) throw error;

      if (FINAL_EVENT_STATES.has(existing.status) || existing.status === "PROCESSING") {
        // PROCESSING significa que o worker (ou outra entrega) esta com o lease.
        return { received: true, duplicate: true };
      }

      // RECEIVED/FAILED sao retomaveis: uma falha anterior nao vira duplicata.
    }

    return this.processExisting(eventId, body);
  }

  /**
   * Caminho unico de processamento, usado pela entrega e pelo worker.
   * Sem `body`, usa o payload sanitizado persistido (retry do worker).
   */
  async processExisting(eventId: string, body?: AsaasWebhookBody): Promise<WebhookResult> {
    const db = this.db();

    let payload = body;
    let attempts = 0;

    if (!payload) {
      const event = await db.webhookEvent.findUnique({ where: { eventId } });

      if (!event) throw new BadRequestException("Evento de webhook desconhecido");
      if (FINAL_EVENT_STATES.has(event.status)) {
        return { received: true, duplicate: true };
      }

      payload = event.payload as AsaasWebhookBody;
      attempts = event.attempts;
    }

    try {
      return await this.process(db, payload, eventId);
    } catch (error) {
      await this.fail(db, eventId, error, attempts);
      throw error;
    }
  }

  /** Falha volta para FAILED com backoff exponencial (teto 1 h), sem lease. */
  private async fail(db: PrismaClient, eventId: string, error: unknown, attempts: number) {
    const delay = Math.min(RETRY_DELAY_MS * 2 ** Math.min(attempts, 6), 60 * 60 * 1000);

    await db.webhookEvent.update({
      where: { eventId },
      data: {
        status: "FAILED",
        attempts: { increment: 1 },
        // Nao persistir mensagens brutas do gateway/banco (podem conter segredos).
        lastError: error instanceof Error ? error.name : "Error",
        nextRetryAt: new Date(Date.now() + delay),
        processingAt: null,
      },
    });
  }

  private async process(
    db: PrismaClient,
    body: AsaasWebhookBody,
    eventId: string,
  ): Promise<WebhookResult> {
    if (body.event && TELEMETRY_EVENTS.has(body.event)) {
      await db.webhookEvent.update({
        where: { eventId },
        data: {
          status: "PROCESSED",
          processedAt: new Date(),
          nextRetryAt: null,
          lastError: null,
          processingAt: null,
        },
      });
      return { received: true };
    }

    const status = body.event ? EVENT_TO_STATUS[body.event] : undefined;
    const isRefundEvent = body.event ? REFUND_EVENTS.has(body.event) : false;
    const isReviewEvent = body.event ? REVIEW_EVENTS.has(body.event) : false;
    const chargebackStatus = body.event ? CHARGEBACK_EVENTS[body.event] : undefined;
    const payment = body.payment;

    if ((!status && !isRefundEvent && !isReviewEvent && !chargebackStatus) || !payment) {
      await db.webhookEvent.update({
        where: { eventId },
        data: { status: "IGNORED", processedAt: new Date(), nextRetryAt: null, processingAt: null },
      });
      return { received: true };
    }

    const charge = await db.charge.findFirst({
      where: {
        OR: [
          ...(payment.externalReference
            ? [{ externalReference: payment.externalReference }]
            : []),
          ...(payment.id ? [{ asaasPaymentId: payment.id }] : []),
        ],
      },
      select: {
        id: true,
        status: true,
        kind: true,
        studentId: true,
        consentWhatsapp: true,
        buyerName: true,
        buyerCpf: true,
        buyerPhone: true,
        buyerEmail: true,
        buyerBirthDate: true,
        buyerAddress: true,
        buyerAddressNumber: true,
        buyerAddressComplement: true,
        buyerProvince: true,
        buyerPostalCode: true,
        buyerCity: true,
        buyerState: true,
        amountCents: true,
        method: true,
        externalReference: true,
        asaasPaymentId: true,
        description: true,
        installments: true,
        paidAt: true,
      },
    });

    if (!charge) {
      await db.webhookEvent.update({
        where: { eventId },
        data: {
          status: "UNMATCHED",
          processedAt: new Date(),
          nextRetryAt: null,
          processingAt: null,
        },
      });
      this.logger.warn(`Webhook sem cobrança correspondente: ${eventId}`);
      return { received: true, review: true };
    }

    if (chargebackStatus) {
      await db.$transaction(async (tx) => {
        await tx.charge.update({
          where: { id: charge.id },
          data: {
            chargebackStatus,
            chargebackReason: payment.chargeback?.reason ?? null,
          },
        });
        await tx.webhookEvent.update({
          where: { eventId },
          data: {
          status: "PROCESSED",
          processedAt: new Date(),
          nextRetryAt: null,
          lastError: null,
          processingAt: null,
        },
        });
      }, TX_OPTIONS);
      this.logger.warn(`Chargeback ${chargebackStatus} na cobrança ${charge.id}.`);
      return { received: true };
    }

    if (isReviewEvent) {
      this.logger.warn(
        `${body.event} na cobrança ${charge.id}: admin deve cancelar/gerar nova cobrança.`,
      );
      return this.markReview(db, eventId);
    }

    if (isRefundEvent) {
      return this.processRefundEvent(db, body, eventId, charge);
    }

    if (body.event === "PAYMENT_RECEIVED") {
      const validation = validateReceivedPayment(charge, payment);

      if (!validation.ok) {
        await db.webhookEvent.update({
          where: { eventId },
          data: {
          status: "UNMATCHED",
          processedAt: new Date(),
          nextRetryAt: null,
          processingAt: null,
        },
        });
        this.logger.warn(
          `Recebimento divergente (${validation.reason}): cobrança ${charge.id} não foi paga.`,
        );
        return { received: true, review: true };
      }
    }

    // O retorno antecipado garante status definido para os eventos da matriz.
    const transition = transitionCharge(charge.status, status as ChargeStatus);

    if (transition.action === "review") {
      await db.webhookEvent.update({
        where: { eventId },
        data: {
          status: "UNMATCHED",
          processedAt: new Date(),
          nextRetryAt: null,
          processingAt: null,
        },
      });
      this.logger.warn(
        `Transição financeira para conciliação: cobrança ${charge.id} ${charge.status} -> ${status}`,
      );
      return { received: true, review: true };
    }

    await db.$transaction(async (tx) => {
      if (transition.action === "apply") {
        await tx.charge.update({
          where: { id: charge.id },
          data: {
            status: transition.status,
            // paidAt so nasce na primeira transicao para PAID (noop nao chega aqui).
            ...(transition.status === "PAID" ? { paidAt: new Date() } : {}),
          },
        });

        if (transition.status === "PAID") {
          // Provisiona/vincula aluno + emite link de 24h na MESMA transação, depois
          // o outbox enfileira escola + aluno. Falha aqui reverte o PAID → Asaas reenvia.
          const student = await this.provisioning.ensureChargeStudent(tx, charge);
          const accessUrl = student ? await this.provisioning.issueFirstAccessToken(tx, student.userId) : null;
          await this.notifications.enqueuePaymentConfirmed(charge, tx, { accessUrl, student });
        }
      }

      await tx.webhookEvent.update({
        where: { eventId },
        data: {
          status: "PROCESSED",
          processedAt: new Date(),
          nextRetryAt: null,
          lastError: null,
          processingAt: null,
        },
      });
    }, TX_OPTIONS);

    return { received: true };
  }

  private async markProcessed(db: PrismaClient, eventId: string): Promise<WebhookResult> {
    await db.webhookEvent.update({
      where: { eventId },
      data: {
        status: "PROCESSED",
        processedAt: new Date(),
        nextRetryAt: null,
        lastError: null,
        processingAt: null,
      },
    });
    return { received: true };
  }

  private async markReview(db: PrismaClient, eventId: string): Promise<WebhookResult> {
    await db.webhookEvent.update({
      where: { eventId },
      data: { status: "UNMATCHED", processedAt: new Date(), nextRetryAt: null },
    });
    return { received: true, review: true };
  }

  /**
   * Estornos: somente itens DONE do array `refunds` contam como devolvidos.
   * IN_PROGRESS/DENIED nunca concluem devolucao nem mudam o status financeiro.
   */
  private async processRefundEvent(
    db: PrismaClient,
    body: AsaasWebhookBody,
    eventId: string,
    charge: ChargeForRefund,
  ): Promise<WebhookResult> {
    const payment = body.payment;
    const refunds = Array.isArray(payment?.refunds) ? payment.refunds : [];
    const ids = refunds.map((refund) => refund.id).filter((id): id is string => Boolean(id));

    if (body.event === "PAYMENT_REFUND_IN_PROGRESS") {
      await db.refund.updateMany({
        where: {
          chargeId: charge.id,
          ...(ids.length > 0
            ? { asaasRefundId: { in: ids } }
            : { status: { in: ["REQUESTED", "PROCESSING"] } }),
        },
        data: { status: "PROCESSING" },
      });
      return this.markProcessed(db, eventId);
    }

    if (body.event === "PAYMENT_REFUND_DENIED") {
      await db.refund.updateMany({
        where: {
          chargeId: charge.id,
          ...(ids.length > 0 ? { asaasRefundId: { in: ids } } : { status: { not: "DONE" } }),
        },
        data: {
          status: "FAILED",
          // Motivo sanitizado e truncado; nunca payload bruto do gateway.
          error: payment?.additionalInfo?.denialReason?.slice(0, 200) ?? "Estorno negado",
        },
      });
      this.logger.warn(`Estorno negado na cobrança ${charge.id}; retry/conciliação manual.`);
      return this.markProcessed(db, eventId);
    }

    const done = refunds.filter(
      (refund): refund is WebhookRefundItem & { id: string; value: number } =>
        refund.status === "DONE" &&
        typeof refund.id === "string" &&
        typeof refund.value === "number",
    );

    if (done.length === 0) {
      this.logger.warn(`Estorno sem item DONE na cobrança ${charge.id}; conciliação manual.`);
      return this.markReview(db, eventId);
    }

    const totalCents = done.reduce((acc, refund) => acc + Math.round((refund.value ?? 0) * 100), 0);
    const next = refundChargeStatus(totalCents, charge.amountCents);

    if (!next) return this.markReview(db, eventId);

    const transition = transitionCharge(charge.status, next);

    if (transition.action === "review") {
      this.logger.warn(
        `Estorno para conciliação: cobrança ${charge.id} ${charge.status} -> ${next}`,
      );
      return this.markReview(db, eventId);
    }

    await db.$transaction(async (tx) => {
      for (const refund of done) {
        const amountCents = Math.round((refund.value ?? 0) * 100);

        await tx.refund.upsert({
          where: { asaasRefundId: refund.id },
          create: {
            chargeId: charge.id,
            asaasRefundId: refund.id,
            amountCents,
            reason: "Estorno confirmado pelo gateway",
            status: "DONE",
            completedAt: new Date(),
          },
          update: { status: "DONE", amountCents, completedAt: new Date() },
        });
      }

      if (transition.action === "apply") {
        await tx.charge.update({
          where: { id: charge.id },
          data: { status: transition.status },
        });
      }

      await tx.webhookEvent.update({
        where: { eventId },
        data: {
          status: "PROCESSED",
          processedAt: new Date(),
          nextRetryAt: null,
          lastError: null,
          processingAt: null,
        },
      });
    }, TX_OPTIONS);

    return { received: true };
  }
}
