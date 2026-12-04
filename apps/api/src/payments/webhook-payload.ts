import type { ChargeMethod, Prisma } from "@prisma/client";

/**
 * Allowlist do webhook Asaas (spec 2026-11-28, §6.5).
 *
 * Persistimos apenas o necessario para conciliacao/auditoria. Nunca cartao,
 * token, split, dados do cliente ou o payload integral.
 */

const EVENT_FIELDS = ["id", "event", "dateCreated"] as const;

const PAYMENT_FIELDS = [
  "id",
  "externalReference",
  "status",
  "value",
  "billingType",
  "invoiceUrl",
  "dateCreated",
  "dueDate",
  "paymentDate",
  "clientPaymentDate",
  "confirmedDate",
] as const;

const REFUND_FIELDS = ["id", "status", "value", "transactionReceiptUrl"] as const;

export type WebhookPayment = {
  id?: string;
  externalReference?: string | null;
  status?: string;
  value?: number;
  billingType?: string;
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Copia apenas primitivos: objetos aninhados fora da allowlist nunca entram. */
function pick(source: Json, fields: readonly string[]): Json {
  const out: Json = {};

  for (const field of fields) {
    const value = source[field];
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      if (typeof value === "number" && !Number.isFinite(value)) continue;
      out[field] = value;
    }
  }

  return out;
}

export function sanitizeWebhookPayload(body: unknown): Prisma.InputJsonValue {
  if (!isObject(body)) return {};

  const sanitized = pick(body, EVENT_FIELDS);

  if (isObject(body.payment)) {
    const payment = pick(body.payment, PAYMENT_FIELDS);

    if (isObject(body.payment.chargeback)) {
      // status/reason sao preservados como vieram, inclusive enums futuros.
      payment.chargeback = pick(body.payment.chargeback, ["status", "reason"]);
    }

    if (Array.isArray(body.payment.refunds)) {
      payment.refunds = body.payment.refunds
        .filter(isObject)
        .map((refund) => pick(refund, REFUND_FIELDS));
    }

    if (isObject(body.payment.additionalInfo)) {
      payment.additionalInfo = pick(body.payment.additionalInfo, ["denialReason"]);
    }

    // Pagamento sem nenhum campo permitido nao gera objeto vazio no payload.
    if (Object.keys(payment).length > 0) {
      sanitized.payment = payment;
    }
  }

  return sanitized as Prisma.InputJsonValue;
}

/**
 * Validacoes obrigatorias antes de qualquer transicao para PAID.
 * Divergencia nao altera a cobranca: vira UNMATCHED para conciliacao manual.
 */
export function validateReceivedPayment(
  charge: {
    amountCents: number;
    method: ChargeMethod;
    externalReference: string;
    asaasPaymentId: string | null;
  },
  payment: WebhookPayment,
): { ok: true } | { ok: false; reason: string } {
  if (payment.status !== "RECEIVED") {
    return { ok: false, reason: "STATUS_MISMATCH" };
  }

  const value = typeof payment.value === "number" ? payment.value : Number.NaN;
  if (!Number.isFinite(value) || Math.round(value * 100) !== charge.amountCents) {
    return { ok: false, reason: "AMOUNT_MISMATCH" };
  }

  if (payment.billingType !== charge.method) {
    return { ok: false, reason: "METHOD_MISMATCH" };
  }

  if (payment.externalReference && payment.externalReference !== charge.externalReference) {
    return { ok: false, reason: "REFERENCE_MISMATCH" };
  }

  if (charge.asaasPaymentId && payment.id && payment.id !== charge.asaasPaymentId) {
    return { ok: false, reason: "PAYMENT_ID_MISMATCH" };
  }

  return { ok: true };
}
