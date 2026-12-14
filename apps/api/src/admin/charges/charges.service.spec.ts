import { BadRequestException, ConflictException } from "@nestjs/common";
import { AdminChargesService } from "./charges.service";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuditService } from "../audit.service";
import type { NotificationsService } from "../../notifications/notifications.service";
import type { PaymentProvisioningService } from "../../payments/payment-provisioning.service";

const mockRefundPayment = jest.fn();

// O servico instancia o AsaasClient direto, entao o modulo e mockado.
// A referencia fica dentro do arrow: o factory roda antes da inicializacao.
jest.mock("../../payments/asaas.client", () => ({
  centsToDecimal: (cents: number) => cents / 100,
  AsaasClient: jest.fn().mockImplementation(() => ({
    refundPayment: (...args: unknown[]) => mockRefundPayment(...args),
  })),
}));

const audit = { record: jest.fn(async () => undefined) } as unknown as AuditService;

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
  issueFirstAccessToken: jest.fn(async () => "http://localhost:5173/primeiro-acesso?token=xyz"),
} as unknown as PaymentProvisioningService;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function makeService(db: Record<string, unknown>) {
  return new AdminChargesService(
    { db } as unknown as PrismaService,
    audit,
    notificationsStub,
    provisioningStub,
  );
}

function paidCharge(days: number) {
  return {
    id: "charge-1",
    status: "PAID",
    amountCents: 190_000,
    paidAt: daysAgo(days),
    asaasPaymentId: "pay-1",
    refunds: [],
  };
}

function baseDb(charge: unknown, overrides: Record<string, unknown> = {}) {
  const db: Record<string, unknown> = {
    charge: {
      findUnique: jest.fn(async () => charge),
      update: jest.fn(async () => ({})),
    },
    refund: {
      create: jest.fn(async () => ({ id: "refund-1" })),
      update: jest.fn(async () => ({})),
    },
    $transaction: jest.fn(async (operations: unknown) => operations),
    ...overrides,
  };

  return db;
}

describe("AdminChargesService.cancel", () => {
  it("recusa cancelar cobrança paga", async () => {
    const service = makeService(baseDb({ id: "charge-1", status: "PAID" }));

    await expect(service.cancel("charge-1", "motivo qualquer", "user-1", null)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe("AdminChargesService.markPaid", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("recusa baixa em cobrança já paga", async () => {
    const service = makeService(baseDb({ id: "charge-1", status: "PAID" }));

    await expect(
      service.markPaid("charge-1", undefined, "user-1", null),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("baixa na mesma transação: provisiona aluno, emite link e enfileira os dois avisos", async () => {
    const full = { ...paidCharge(0), status: "PENDING", kind: "PLAN", studentId: null };
    const txChargeUpdate = jest.fn(async () => ({ id: "charge-1", status: "PAID", paidAt: new Date() }));
    const tx = {
      charge: {
        findUnique: jest.fn(async () => full),
        update: txChargeUpdate,
      },
    };
    const db = baseDb({ id: "charge-1", status: "PENDING" }, {
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    });
    const service = makeService(db);

    const result = await service.markPaid("charge-1", "balcão", "user-1", "127.0.0.1");

    expect(result.status).toBe("PAID");
    expect(provisioningStub.ensureChargeStudent).toHaveBeenCalledWith(tx, expect.objectContaining({ id: "charge-1" }));
    expect(provisioningStub.issueFirstAccessToken).toHaveBeenCalledWith(tx, "user-1");
    expect(notificationsStub.enqueuePaymentConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({ id: "charge-1", paidAt: expect.any(Date) }),
      tx,
      expect.objectContaining({
        accessUrl: expect.stringContaining("/primeiro-acesso?token="),
        student: expect.objectContaining({ id: "student-1" }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CHARGE_MARKED_PAID", entityId: "charge-1" }),
    );
    // flush best-effort não bloqueia: chamado mas não await dentro do retorno
    expect(notificationsStub.processPending).toHaveBeenCalled();
  });
});

describe("AdminChargesService.refund", () => {
  beforeEach(() => {
    mockRefundPayment.mockReset();
  });

  it("recusa estorno de cobrança não paga", async () => {
    const service = makeService(baseDb({ id: "charge-1", status: "PENDING", refunds: [] }));

    await expect(
      service.refund("charge-1", { reason: "cliente desistiu" }, "user-1", null),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("recusa segundo estorno na mesma cobrança", async () => {
    const service = makeService(
      baseDb({ ...paidCharge(1), refunds: [{ id: "refund-0", status: "DONE" }] }),
    );

    await expect(
      service.refund("charge-1", { reason: "cliente desistiu" }, "user-1", null),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("estorna integral dentro dos 7 dias e marca a cobrança como REFUNDED", async () => {
    mockRefundPayment.mockResolvedValue({ id: "ref-1", status: "DONE" });

    const chargeUpdate = jest.fn(async () => ({}));
    const db = baseDb(paidCharge(2), {
      charge: {
        findUnique: jest.fn(async () => paidCharge(2)),
        update: chargeUpdate,
      },
    });

    const result = await makeService(db).refund(
      "charge-1",
      { reason: "arrependimento" },
      "user-1",
      null,
    );

    expect(result.refundableCents).toBe(190_000);
    expect(mockRefundPayment).toHaveBeenCalledWith("pay-1", 1900);
    expect(chargeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "REFUNDED" } }),
    );
  });

  it("aplica retenção de 10% depois dos 7 dias", async () => {
    mockRefundPayment.mockResolvedValue({ id: "ref-2", status: "DONE" });

    const db = baseDb(paidCharge(20), {
      charge: { findUnique: jest.fn(async () => paidCharge(20)), update: jest.fn(async () => ({})) },
    });

    const result = await makeService(db).refund(
      "charge-1",
      { reason: "cancelamento tardio" },
      "user-1",
      null,
    );

    expect(result.retainedCents).toBe(19_000);
    expect(result.refundableCents).toBe(171_000);
  });

  it("mantém a cobrança paga quando o gateway falha", async () => {
    mockRefundPayment.mockRejectedValue(new Error("Asaas fora do ar"));

    const chargeUpdate = jest.fn(async () => ({}));
    const refundUpdate = jest.fn(async () => ({}));
    const db = baseDb(paidCharge(1), {
      charge: { findUnique: jest.fn(async () => paidCharge(1)), update: chargeUpdate },
      refund: {
        create: jest.fn(async () => ({ id: "refund-1" })),
        update: refundUpdate,
      },
    });

    await expect(
      makeService(db).refund("charge-1", { reason: "cliente desistiu" }, "user-1", null),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(chargeUpdate).not.toHaveBeenCalled();
    expect(refundUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }),
    );
  });
});
