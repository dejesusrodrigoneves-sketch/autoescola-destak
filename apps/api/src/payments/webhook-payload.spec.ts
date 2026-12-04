import type { ChargeMethod } from "@prisma/client";
import { sanitizeWebhookPayload, validateReceivedPayment } from "./webhook-payload";

type SanitizedPayment = {
  status?: string;
  chargeback?: unknown;
  refunds?: unknown;
  additionalInfo?: unknown;
  [key: string]: unknown;
};

type SanitizedPayload = {
  id?: string;
  event?: string;
  dateCreated?: string;
  payment: SanitizedPayment;
  [key: string]: unknown;
};

const charge1900 = {
  amountCents: 190000,
  method: "PIX" as ChargeMethod,
  externalReference: "destak-abc",
  asaasPaymentId: "pay-1",
};

const received = {
  id: "pay-1",
  externalReference: "destak-abc",
  status: "RECEIVED",
  value: 1900,
  billingType: "PIX",
};

/** Payload no formato oficial do Asaas, incluindo dados que nunca podem ser salvos. */
const fullOfficialPayload = {
  id: "evt-1",
  event: "PAYMENT_RECEIVED",
  dateCreated: "2026-11-28 10:00:00",
  apiKey: "$aact_segredo",
  payment: {
    id: "pay-1",
    externalReference: "destak-abc",
    status: "RECEIVED",
    value: 1900,
    billingType: "PIX",
    invoiceUrl: "https://invoice.exemplo/pay-1",
    dateCreated: "2026-11-28",
    dueDate: "2026-11-28",
    paymentDate: "2026-11-28",
    creditCard: { creditCardNumber: "5162306219378829", creditCardBrand: "VISA" },
    creditCardToken: "token-sensivel",
    customer: "cus_123",
    description: "Plano B",
    split: [{ walletId: "wallet", fixedValue: 10 }],
  },
};

describe("sanitizeWebhookPayload", () => {
  it("não persiste creditCard nem creditCardToken", () => {
    const sanitized = sanitizeWebhookPayload(fullOfficialPayload) as SanitizedPayload;

    expect(sanitized.payment).not.toHaveProperty("creditCard");
    expect(sanitized.payment).not.toHaveProperty("creditCardToken");
    expect(JSON.stringify(sanitized)).not.toContain("5162306219378829");
    expect(JSON.stringify(sanitized)).not.toContain("token-sensivel");
  });

  it("descarta chaves fora da allowlist, inclusive segredos no topo", () => {
    const sanitized = sanitizeWebhookPayload(fullOfficialPayload) as SanitizedPayload;

    expect(sanitized).not.toHaveProperty("apiKey");
    expect(sanitized.payment).not.toHaveProperty("split");
    expect(sanitized.payment).not.toHaveProperty("customer");
    expect(JSON.stringify(sanitized)).not.toContain("$aact_segredo");
  });

  it("mantém os campos permitidos do evento e do pagamento", () => {
    const sanitized = sanitizeWebhookPayload(fullOfficialPayload) as SanitizedPayload;

    expect(sanitized.id).toBe("evt-1");
    expect(sanitized.event).toBe("PAYMENT_RECEIVED");
    expect(sanitized.dateCreated).toBe("2026-11-28 10:00:00");
    expect(sanitized.payment).toMatchObject({
      id: "pay-1",
      externalReference: "destak-abc",
      status: "RECEIVED",
      value: 1900,
      billingType: "PIX",
      invoiceUrl: "https://invoice.exemplo/pay-1",
      dueDate: "2026-11-28",
    });
  });

  it("sanitiza chargeback, refunds e additionalInfo sem vazar cartão", () => {
    const sanitized = sanitizeWebhookPayload({
      id: "evt-2",
      event: "PAYMENT_PARTIALLY_REFUNDED",
      payment: {
        id: "pay-1",
        creditCardToken: "nao-salvar",
        chargeback: { status: "REQUESTED", reason: "FRAUD", raw: "descartar" },
        refunds: [
          {
            id: "ref-1",
            status: "DONE",
            value: 100,
            transactionReceiptUrl: "https://recibo.exemplo/1",
            creditCard: { number: "4111111111111111" },
          },
        ],
        additionalInfo: { denialReason: "Saldo insuficiente", internal: "descartar" },
      },
    }) as SanitizedPayload;

    expect(sanitized.payment.chargeback).toEqual({ status: "REQUESTED", reason: "FRAUD" });
    expect(sanitized.payment.refunds).toEqual([
      {
        id: "ref-1",
        status: "DONE",
        value: 100,
        transactionReceiptUrl: "https://recibo.exemplo/1",
      },
    ]);
    expect(sanitized.payment.additionalInfo).toEqual({ denialReason: "Saldo insuficiente" });
    expect(JSON.stringify(sanitized)).not.toContain("4111111111111111");
    expect(JSON.stringify(sanitized)).not.toContain("nao-salvar");
  });

  it("tolera entradas inesperadas sem lançar exceção", () => {
    expect(sanitizeWebhookPayload(null)).toEqual({});
    expect(sanitizeWebhookPayload("texto")).toEqual({});
    expect(sanitizeWebhookPayload([])).toEqual({});
    expect(sanitizeWebhookPayload({ payment: "string" })).toEqual({});
    expect(sanitizeWebhookPayload({ payment: { refunds: "nada" } })).toEqual({});
  });
});

describe("validateReceivedPayment", () => {
  it("aceita recebimento íntegro e coerente", () => {
    expect(validateReceivedPayment(charge1900, received)).toEqual({ ok: true });
  });

  it("rejeita valor divergente", () => {
    expect(validateReceivedPayment(charge1900, { ...received, value: 18.99 })).toEqual({
      ok: false,
      reason: "AMOUNT_MISMATCH",
    });
  });

  it("rejeita método divergente", () => {
    expect(validateReceivedPayment(charge1900, { ...received, billingType: "BOLETO" })).toEqual({
      ok: false,
      reason: "METHOD_MISMATCH",
    });
  });

  it("rejeita status que não seja RECEIVED", () => {
    expect(validateReceivedPayment(charge1900, { ...received, status: "CONFIRMED" })).toEqual({
      ok: false,
      reason: "STATUS_MISMATCH",
    });
  });

  it("rejeita referência externa divergente", () => {
    expect(
      validateReceivedPayment(charge1900, { ...received, externalReference: "outra-ref" }),
    ).toEqual({ ok: false, reason: "REFERENCE_MISMATCH" });
  });

  it("rejeita id de pagamento divergente do já conhecido", () => {
    expect(validateReceivedPayment(charge1900, { ...received, id: "pay-outro" })).toEqual({
      ok: false,
      reason: "PAYMENT_ID_MISMATCH",
    });
  });

  it("não exige id quando a cobrança ainda não conhece o pagamento", () => {
    expect(
      validateReceivedPayment({ ...charge1900, asaasPaymentId: null }, received),
    ).toEqual({ ok: true });
  });

  it("rejeita valor ausente ou não numérico", () => {
    const { value: _omit, ...withoutValue } = received;
    expect(validateReceivedPayment(charge1900, withoutValue)).toEqual({
      ok: false,
      reason: "AMOUNT_MISMATCH",
    });
    expect(validateReceivedPayment(charge1900, { ...received, value: Number.NaN })).toEqual({
      ok: false,
      reason: "AMOUNT_MISMATCH",
    });
  });
});
