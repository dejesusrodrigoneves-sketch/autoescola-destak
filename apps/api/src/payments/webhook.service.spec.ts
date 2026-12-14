import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { WebhookService } from "./webhook.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { NotificationsService } from "../notifications/notifications.service";
import type { PaymentProvisioningService } from "./payment-provisioning.service";

const notificationsStub = {
  enqueuePaymentConfirmed: jest.fn(async () => undefined),
  processPending: jest.fn(async () => 0),
} as unknown as NotificationsService;

const provisioningStub = {
  ensureChargeStudent: jest.fn(async () => ({
    id: "student-1",
    userId: "user-1",
    phone: "5521999998888",
    consentWhatsapp: true,
  })),
  issueFirstAccessToken: jest.fn(async () => "http://localhost:5173/primeiro-acesso?token=abc123"),
} as unknown as PaymentProvisioningService;

const baseCharge = {
  id: "charge-1",
  status: "PENDING",
  kind: "PLAN",
  studentId: null,
  consentWhatsapp: true,
  buyerName: "Aluno Teste",
  amountCents: 190000,
  method: "PIX",
  externalReference: "destak-abc",
  asaasPaymentId: "pay-1",
  description: "Plano B",
};

type TxMock = {
  charge: { update: jest.Mock };
  webhookEvent: { update: jest.Mock };
  refund: { upsert: jest.Mock };
};

type DbMock = {
  webhookEvent: {
    create: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
  };
  charge: { findFirst: jest.Mock };
  refund: { updateMany: jest.Mock };
  $transaction: jest.Mock;
  tx: TxMock;
};

function makeService(db: DbMock | null) {
  const prisma = { db } as unknown as PrismaService;
  return new WebhookService(prisma, notificationsStub, provisioningStub);
}

function baseDb(): DbMock {
  const tx: TxMock = {
    charge: { update: jest.fn(async () => ({})) },
    webhookEvent: { update: jest.fn(async () => ({})) },
    refund: { upsert: jest.fn(async () => ({})) },
  };

  return {
    webhookEvent: {
      create: jest.fn(async () => ({ status: "RECEIVED" })),
      findUnique: jest.fn(async () => ({ status: "PROCESSED" })),
      update: jest.fn(async () => ({})),
    },
    charge: { findFirst: jest.fn(async () => ({ ...baseCharge })) },
    refund: { updateMany: jest.fn(async () => ({ count: 1 })) },
    $transaction: jest.fn(async (fn: (transaction: TxMock) => Promise<unknown>) => fn(tx)),
    tx,
  };
}

function duplicateError() {
  return new Prisma.PrismaClientKnownRequestError("unique", {
    code: "P2002",
    clientVersion: "6.19.3",
  });
}

const paidEvent = {
  id: "evt-1",
  event: "PAYMENT_RECEIVED",
  payment: {
    id: "pay-1",
    externalReference: "destak-abc",
    status: "RECEIVED",
    value: 1900,
    billingType: "PIX",
  },
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("WebhookService.isTokenValid", () => {
  const original = process.env.ASAAS_WEBHOOK_TOKEN;

  afterEach(() => {
    process.env.ASAAS_WEBHOOK_TOKEN = original;
  });

  it("rejeita quando o token esperado não está configurado", () => {
    delete process.env.ASAAS_WEBHOOK_TOKEN;
    expect(makeService(null).isTokenValid("qualquer")).toBe(false);
  });

  it("rejeita token diferente", () => {
    process.env.ASAAS_WEBHOOK_TOKEN = "segredo";
    expect(makeService(null).isTokenValid("outro")).toBe(false);
  });

  it("aceita o token correto", () => {
    process.env.ASAAS_WEBHOOK_TOKEN = "segredo";
    expect(makeService(null).isTokenValid("segredo")).toBe(true);
  });
});

describe("WebhookService.handle — durabilidade e transações", () => {
  it("confirma PAID, evento e outbox na mesma transação, sem envio síncrono", async () => {
    const db = baseDb();

    await expect(makeService(db).handle(paidEvent)).resolves.toEqual({ received: true });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "charge-1" },
        data: expect.objectContaining({ status: "PAID", paidAt: expect.any(Date) }),
      }),
    );
    expect(notificationsStub.enqueuePaymentConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({ id: "charge-1" }),
      db.tx,
      expect.objectContaining({
        accessUrl: expect.stringContaining("/primeiro-acesso?token="),
        student: expect.objectContaining({ id: "student-1", consentWhatsapp: true }),
      }),
    );
    expect(provisioningStub.ensureChargeStudent).toHaveBeenCalledWith(db.tx, expect.objectContaining({ id: "charge-1" }));
    expect(provisioningStub.issueFirstAccessToken).toHaveBeenCalledWith(db.tx, "user-1");
    expect(db.tx.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSED" }) }),
    );
    expect(notificationsStub.processPending).not.toHaveBeenCalled();
  });

  it("não reprograma paidAt nem enfileira aviso ao marcar OVERDUE", async () => {
    const db = baseDb();

    await makeService(db).handle({
      id: "evt-2",
      event: "PAYMENT_OVERDUE",
      payment: { id: "pay-1" },
    });

    const data = db.tx.charge.update.mock.calls[0]?.[0]?.data as Record<string, unknown>;
    expect(data.status).toBe("OVERDUE");
    expect(data.paidAt).toBeUndefined();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
    expect(provisioningStub.ensureChargeStudent).not.toHaveBeenCalled();
  });

  it("charge EXTRA paga: enfileira só a escola (sem aluno/link)", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, kind: "EXTRA", studentId: "student-x" });
    provisioningStub.ensureChargeStudent.mockResolvedValueOnce(null);

    await makeService(db).handle(paidEvent);

    expect(notificationsStub.enqueuePaymentConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({ id: "charge-1" }),
      db.tx,
      expect.objectContaining({ accessUrl: null, student: null }),
    );
    expect(provisioningStub.issueFirstAccessToken).not.toHaveBeenCalled();
  });

  it("ignora duplicata cujo evento já chegou a estado final", async () => {
    const db = baseDb();
    db.webhookEvent.create.mockRejectedValue(duplicateError());
    db.webhookEvent.findUnique.mockResolvedValue({ status: "PROCESSED" });

    await expect(makeService(db).handle(paidEvent)).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("reprocessa evento existente que ficou FAILED", async () => {
    const db = baseDb();
    db.webhookEvent.create.mockRejectedValue(duplicateError());
    db.webhookEvent.findUnique.mockResolvedValue({ status: "FAILED" });

    await expect(makeService(db).handle(paidEvent)).resolves.toEqual({ received: true });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("marca FAILED com retry quando o processamento quebra", async () => {
    const db = baseDb();
    db.$transaction.mockRejectedValueOnce(new Error("falha temporária com segredo-que-não-deve-sair"));

    await expect(makeService(db).handle(paidEvent)).rejects.toThrow("falha temporária");

    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId: "evt-1" },
        data: expect.objectContaining({
          status: "FAILED",
          attempts: { increment: 1 },
          nextRetryAt: expect.any(Date),
        }),
      }),
    );
  });

  it("rejeita payload malformado antes de escrever", async () => {
    const db = baseDb();

    await expect(makeService(db).handle(null)).rejects.toBeInstanceOf(BadRequestException);
    await expect(makeService(db).handle("payload")).rejects.toBeInstanceOf(BadRequestException);
    await expect(makeService(db).handle([])).rejects.toBeInstanceOf(BadRequestException);
    expect(db.webhookEvent.create).not.toHaveBeenCalled();
  });

  it("não deixa PAID regredir para OVERDUE e sinaliza revisão", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, status: "PAID" });

    await expect(
      makeService(db).handle({
        id: "evt-late",
        event: "PAYMENT_OVERDUE",
        payment: { id: "pay-1" },
      }),
    ).resolves.toEqual({ received: true, review: true });

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "UNMATCHED" }) }),
    );
  });

  it("registra cobrança desconhecida para conciliação, sem erro 500", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue(null);

    await expect(makeService(db).handle(paidEvent)).resolves.toEqual({
      received: true,
      review: true,
    });
    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "UNMATCHED" }) }),
    );
  });

  it("ignora evento desconhecido sem procurar cobrança", async () => {
    const db = baseDb();

    await makeService(db).handle({
      id: "evt-3",
      event: "PAYMENT_AWAITING_RISK_ANALYSIS",
      payment: { id: "pay-1" },
    });

    expect(db.charge.findFirst).not.toHaveBeenCalled();
    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "IGNORED" }) }),
    );
  });

  it("trata PAID repetido como noop, sem nova cobrança ou notificação", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, status: "PAID" });

    await makeService(db).handle(paidEvent);

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });

  it("não desfaz cobrança estornada por evento fora de ordem", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, status: "REFUNDED" });

    await expect(makeService(db).handle(paidEvent)).resolves.toEqual({
      received: true,
      review: true,
    });
    expect(db.tx.charge.update).not.toHaveBeenCalled();
  });

  it("retorna 503 quando não há banco; nunca confirma recebimento", async () => {
    await expect(makeService(null).handle(paidEvent)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe("WebhookService.handle — confirmação apenas por RECEIVED e payload sanitizado", () => {
  it("PAYMENT_CONFIRMED é telemetria: evento processado, sem cobrança, paidAt ou aviso", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue(null); // nem cobrança correspondente é exigida

    await expect(
      makeService(db).handle({
        id: "evt-confirmed",
        event: "PAYMENT_CONFIRMED",
        payment: { id: "pay-1", status: "CONFIRMED", value: 1900, billingType: "PIX" },
      }),
    ).resolves.toEqual({ received: true });

    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSED" }) }),
    );
    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(db.charge.findFirst).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });

  it("PAYMENT_RECEIVED_IN_CASH não confirma PAID", async () => {
    const db = baseDb();

    await makeService(db).handle({
      id: "evt-cash",
      event: "PAYMENT_RECEIVED_IN_CASH",
      payment: { ...paidEvent.payment, status: "RECEIVED_IN_CASH" },
    });

    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });

  it("persiste somente o payload sanitizado, mesmo com chaves inesperadas", async () => {
    const db = baseDb();

    await expect(
      makeService(db).handle({
        ...paidEvent,
        apiKey: "$aact_segredo",
        payment: {
          ...paidEvent.payment,
          creditCard: { creditCardNumber: "5162306219378829" },
          creditCardToken: "token-sensivel",
          unexpected: { nested: true },
        },
      }),
    ).resolves.toEqual({ received: true });

    const saved = db.webhookEvent.create.mock.calls[0][0].data.payload as {
      payment: { status?: string; [key: string]: unknown };
    };
    expect(saved.payment).not.toHaveProperty("creditCard");
    expect(saved.payment).not.toHaveProperty("creditCardToken");
    expect(saved.payment).not.toHaveProperty("unexpected");
    expect(saved).not.toHaveProperty("apiKey");
    expect(saved.payment.status).toBe("RECEIVED");
    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PAID" }) }),
    );
  });

  it.each([
    ["valor", { value: 18.99 }],
    ["método", { billingType: "BOLETO" }],
    ["status", { status: "CONFIRMED" }],
    ["referência", { externalReference: "outra-ref" }],
    ["id do pagamento", { id: "pay-outro" }],
  ])("divergência de %s não marca PAID e abre conciliação", async (_campo, override) => {
    const db = baseDb();

    await expect(
      makeService(db).handle({
        ...paidEvent,
        payment: { ...paidEvent.payment, ...override },
      }),
    ).resolves.toEqual({ received: true, review: true });

    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "UNMATCHED" }) }),
    );
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });
});

describe("WebhookService.handle — ciclo de estornos", () => {
  const paidCharge = { ...baseCharge, status: "PAID" };

  it("REFUND_IN_PROGRESS preserva PAID e marca o estorno como PROCESSING", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge });

    await makeService(db).handle({
      id: "evt-rip",
      event: "PAYMENT_REFUND_IN_PROGRESS",
      payment: { id: "pay-1", refunds: [{ id: "ref-1", status: "PENDING", value: 1900 }] },
    });

    expect(db.refund.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSING" }) }),
    );
    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });

  it("PARTIALLY_REFUNDED com retenção de 10% marca PARTIALLY_REFUNDED e preserva o item", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge });

    await makeService(db).handle({
      id: "evt-partial",
      event: "PAYMENT_PARTIALLY_REFUNDED",
      payment: {
        id: "pay-1",
        refunds: [{ id: "ref-1", status: "DONE", value: 1710 }],
      },
    });

    expect(db.tx.refund.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { asaasRefundId: "ref-1" },
        create: expect.objectContaining({ amountCents: 171000, status: "DONE" }),
      }),
    );
    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PARTIALLY_REFUNDED" }),
      }),
    );
    const data = db.tx.charge.update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.paidAt).toBeUndefined();
  });

  it("parciais 4000 + 6000 acumulam até REFUNDED, com ids distintos", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge, amountCents: 10000 });

    await makeService(db).handle({
      id: "evt-two",
      event: "PAYMENT_PARTIALLY_REFUNDED",
      payment: {
        id: "pay-1",
        refunds: [
          { id: "ref-1", status: "DONE", value: 40 },
          { id: "ref-2", status: "DONE", value: 60 },
        ],
      },
    });

    const ids = db.tx.refund.upsert.mock.calls.map((call) => call[0].where.asaasRefundId);
    expect(ids).toEqual(["ref-1", "ref-2"]);
    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "REFUNDED" }) }),
    );
  });

  it("item PENDING/CANCELLED não conta como devolvido", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge });

    await expect(
      makeService(db).handle({
        id: "evt-pending-refund",
        event: "PAYMENT_REFUNDED",
        payment: { id: "pay-1", refunds: [{ id: "ref-1", status: "PENDING", value: 1900 }] },
      }),
    ).resolves.toEqual({ received: true, review: true });

    expect(db.tx.refund.upsert).not.toHaveBeenCalled();
    expect(db.tx.charge.update).not.toHaveBeenCalled();
  });

  it("evento parcial repetido é idempotente: mesmo asaasRefundId, sem regressão", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge, status: "PARTIALLY_REFUNDED" });

    await makeService(db).handle({
      id: "evt-partial-2",
      event: "PAYMENT_PARTIALLY_REFUNDED",
      payment: { id: "pay-1", refunds: [{ id: "ref-1", status: "DONE", value: 1710 }] },
    });

    expect(db.tx.refund.upsert).toHaveBeenCalledTimes(1);
    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(db.tx.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSED" }) }),
    );
  });

  it("REFUND_DENIED marca o estorno como FAILED e preserva o status financeiro", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge, status: "PARTIALLY_REFUNDED" });

    await makeService(db).handle({
      id: "evt-denied",
      event: "PAYMENT_REFUND_DENIED",
      payment: {
        id: "pay-1",
        refunds: [{ id: "ref-2", status: "DENIED", value: 190 }],
        additionalInfo: { denialReason: "Saldo insuficiente" },
      },
    });

    expect(db.refund.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ asaasRefundId: { in: ["ref-2"] } }),
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
    expect(db.tx.charge.update).not.toHaveBeenCalled();
  });

  it("PAID não aceita RECEIVED após estorno parcial sem regressão de paidAt", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge, status: "PARTIALLY_REFUNDED" });

    await makeService(db).handle(paidEvent);

    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });
});

describe("WebhookService.handle — boleto cancelado e recusa de captura", () => {
  it.each(["PENDING", "OVERDUE"])("boleto cancelado em %s vira CANCELED", async (status) => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, status, method: "BOLETO" });

    await makeService(db).handle({
      id: `evt-slip-${status}`,
      event: "PAYMENT_BANK_SLIP_CANCELLED",
      payment: { id: "pay-1", billingType: "BOLETO" },
    });

    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "CANCELED" }) }),
    );
    const data = db.tx.charge.update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.paidAt).toBeUndefined();
  });

  it("boleto cancelado depois de pago não regride: vai para conciliação", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, status: "PAID", method: "BOLETO" });

    await expect(
      makeService(db).handle({
        id: "evt-slip-paid",
        event: "PAYMENT_BANK_SLIP_CANCELLED",
        payment: { id: "pay-1", billingType: "BOLETO" },
      }),
    ).resolves.toEqual({ received: true, review: true });

    expect(db.tx.charge.update).not.toHaveBeenCalled();
  });

  it("recusa de captura no cartão nunca marca PAID e fica UNMATCHED para reemissão", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...baseCharge, method: "CREDIT_CARD" });

    await expect(
      makeService(db).handle({
        id: "evt-refused",
        event: "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
        payment: { id: "pay-1", billingType: "CREDIT_CARD", status: "REFUSED" },
      }),
    ).resolves.toEqual({ received: true, review: true });

    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "UNMATCHED" }) }),
    );
    expect(db.tx.charge.update).not.toHaveBeenCalled();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });
});

describe("WebhookService.handle — chargeback é risco, não estorno", () => {
  const paidCharge = { ...baseCharge, status: "PAID", method: "CREDIT_CARD" };

  it.each([
    ["PAYMENT_CHARGEBACK_REQUESTED", "REQUESTED"],
    ["PAYMENT_CHARGEBACK_DISPUTE", "IN_DISPUTE"],
    ["PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "REVERSED"],
  ])("%s registra chargebackStatus=%s sem mudar o financeiro", async (event, expected) => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge });

    await makeService(db).handle({
      id: `evt-${event}`,
      event,
      payment: { id: "pay-1", chargeback: { status: expected, reason: "FRAUD" } },
    });

    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { chargebackStatus: expected, chargebackReason: "FRAUD" },
      }),
    );
    const data = db.tx.charge.update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.status).toBeUndefined();
    expect(data.paidAt).toBeUndefined();
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });

  it("enum de motivo desconhecido é preservado verbatim, sem exceção", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge });

    await expect(
      makeService(db).handle({
        id: "evt-future-reason",
        event: "PAYMENT_CHARGEBACK_REQUESTED",
        payment: { id: "pay-1", chargeback: { status: "REQUESTED", reason: "NEW_FUTURE_REASON" } },
      }),
    ).resolves.toEqual({ received: true });

    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ chargebackReason: "NEW_FUTURE_REASON" }),
      }),
    );
  });

  it("reversão não recria paidAt nem emite novo aviso de pagamento", async () => {
    const db = baseDb();
    db.charge.findFirst.mockResolvedValue({ ...paidCharge, chargebackStatus: "IN_DISPUTE" });

    await makeService(db).handle({
      id: "evt-reversal",
      event: "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
      payment: { id: "pay-1", chargeback: { status: "REVERSED" } },
    });

    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { chargebackStatus: "REVERSED", chargebackReason: null } }),
    );
    expect(notificationsStub.enqueuePaymentConfirmed).not.toHaveBeenCalled();
  });
});

describe("WebhookService — corrida entre entrega e worker", () => {
  it("entrega duplicada durante PROCESSING é tratada como duplicata, sem reprocessar", async () => {
    const db = baseDb();
    db.webhookEvent.create.mockRejectedValue(duplicateError());
    db.webhookEvent.findUnique.mockResolvedValue({ status: "PROCESSING" });

    await expect(makeService(db).handle(paidEvent)).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("processExisting em estado final não repete efeitos", async () => {
    const db = baseDb();
    db.webhookEvent.findUnique.mockResolvedValue({ status: "PROCESSED", payload: paidEvent });

    await expect(makeService(db).processExisting("evt-1")).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("processExisting usa o payload persistido e limpa o lease no sucesso", async () => {
    const db = baseDb();
    db.webhookEvent.findUnique.mockResolvedValue({ status: "FAILED", payload: paidEvent, attempts: 1 });

    await makeService(db).processExisting("evt-1");

    expect(db.tx.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PAID" }) }),
    );
    expect(db.tx.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PROCESSED", processingAt: null }),
      }),
    );
  });

  it("falha no processExisting devolve FAILED com backoff e sem lease", async () => {
    const db = baseDb();
    db.webhookEvent.findUnique.mockResolvedValue({ status: "FAILED", payload: paidEvent, attempts: 1 });
    db.$transaction.mockRejectedValueOnce(new Error("falha temporária"));

    await expect(makeService(db).processExisting("evt-1")).rejects.toThrow("falha temporária");

    expect(db.webhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          processingAt: null,
          nextRetryAt: expect.any(Date),
        }),
      }),
    );
  });
});
