import { ConflictException } from "@nestjs/common";
import { AdminChargesService } from "./charges.service";
import { AsaasClient } from "../../payments/asaas.client";
import type { AsaasPayment } from "../../payments/asaas.client";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuditService } from "../audit.service";
import type { NotificationsService } from "../../notifications/notifications.service";
import type { PaymentProvisioningService } from "../../payments/payment-provisioning.service";

const auditStub = { record: jest.fn(async () => undefined) } as unknown as AuditService;
const notificationsStub = {
  enqueuePaymentConfirmed: jest.fn(async () => undefined),
  processPending: jest.fn(async () => 0),
} as unknown as NotificationsService;
const provisioningStub = {
  ensureChargeStudent: jest.fn(),
  issueFirstAccessToken: jest.fn(),
} as unknown as PaymentProvisioningService;

const DAY_MS = 24 * 60 * 60 * 1000;

function makeCharge(overrides: Record<string, unknown> = {}) {
  return {
    id: "charge-1",
    status: "PAID",
    amountCents: 190000,
    paidAt: new Date(Date.now() - DAY_MS), // dentro de 7 dias: estorno integral
    asaasPaymentId: "pay-1",
    refunds: [] as { id: string; status: string }[],
    ...overrides,
  };
}

function makeDb(charge: ReturnType<typeof makeCharge>) {
  const tx = {
    refund: { update: jest.fn(async () => ({})), create: jest.fn(async () => ({})) },
    charge: { update: jest.fn(async () => ({})) },
  };

  return {
    charge: { findUnique: jest.fn(async () => charge), update: tx.charge.update },
    refund: {
      create: jest.fn(async () => ({ id: "local-refund-1" })),
      update: tx.refund.update,
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    tx,
  };
}

type Db = ReturnType<typeof makeDb>;

function makeService(db: Db) {
  return new AdminChargesService(
    { db } as unknown as PrismaService,
    auditStub,
    notificationsStub,
    provisioningStub,
  );
}

function paymentWithRefunds(refunds: { id: string; status: string; value: number }[]) {
  return { id: "pay-1", refunds } as unknown as AsaasPayment;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("AdminChargesService.refund — conclusão somente com DONE", () => {
  it("resposta PENDING não marca DONE nem muda a cobrança", async () => {
    const db = makeDb(makeCharge());
    jest
      .spyOn(AsaasClient.prototype, "refundPayment")
      .mockResolvedValue({ id: "ref-1", status: "PENDING" });

    await expect(
      makeService(db).refund("charge-1", { reason: "desistência" }, "admin-1", null),
    ).resolves.toMatchObject({ status: "PROCESSING" });

    type RefundUpdateData = { status?: string; completedAt?: Date | null };
    const refundCalls = db.refund.update.mock.calls as unknown as {
      data: RefundUpdateData;
    }[][];
    const refundUpdate = refundCalls.at(-1)?.[0] as { data: RefundUpdateData };
    expect(refundUpdate.data.status).toBe("PROCESSING");
    expect(refundUpdate.data.completedAt).toBeUndefined();
    expect(db.charge.update).not.toHaveBeenCalled();
  });

  it("DONE integral dentro de 7 dias marca REFUNDED", async () => {
    const db = makeDb(makeCharge());
    jest
      .spyOn(AsaasClient.prototype, "refundPayment")
      .mockResolvedValue({ id: "ref-1", status: "DONE" });

    await makeService(db).refund("charge-1", { reason: "desistência" }, "admin-1", null);

    expect(db.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "REFUNDED" }) }),
    );
    expect(db.refund.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "DONE",
          asaasRefundId: "ref-1",
          completedAt: expect.any(Date),
        }),
      }),
    );
  });

  it("DONE com retenção de 10% marca PARTIALLY_REFUNDED", async () => {
    const db = makeDb(makeCharge({ paidAt: new Date(Date.now() - 30 * DAY_MS) }));
    jest
      .spyOn(AsaasClient.prototype, "refundPayment")
      .mockResolvedValue({ id: "ref-1", status: "DONE" });

    await makeService(db).refund("charge-1", { reason: "desistência" }, "admin-1", null);

    expect(db.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PARTIALLY_REFUNDED" }) }),
    );
  });

  it.each(["DONE", "PROCESSING", "REQUESTED"])(
    "segunda solicitação manual com estorno %s continua bloqueada",
    async (status) => {
      const db = makeDb(makeCharge({ refunds: [{ id: "r1", status }] }));
      const refundSpy = jest.spyOn(AsaasClient.prototype, "refundPayment");

      await expect(
        makeService(db).refund("charge-1", { reason: "de novo" }, "admin-1", null),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(refundSpy).not.toHaveBeenCalled();
    },
  );
});

describe("AdminChargesService.refund — retry seguro após FAILED", () => {
  it("reutiliza o refund FAILED e consulta o gateway antes de outro POST", async () => {
    const db = makeDb(makeCharge({ refunds: [{ id: "r1", status: "FAILED" }] }));
    const getPayment = jest
      .spyOn(AsaasClient.prototype, "getPayment")
      .mockResolvedValue(paymentWithRefunds([]));
    const refundPayment = jest
      .spyOn(AsaasClient.prototype, "refundPayment")
      .mockResolvedValue({ id: "ref-2", status: "DONE" });

    await makeService(db).refund("charge-1", { reason: "retry" }, "admin-1", null);

    expect(db.refund.create).not.toHaveBeenCalled();
    expect(getPayment).toHaveBeenCalledWith("pay-1");
    expect(refundPayment).toHaveBeenCalledTimes(1);
    expect(db.refund.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "r1" } }),
    );
  });

  it("gateway já com DONE reconcilia sem novo POST de estorno", async () => {
    const db = makeDb(makeCharge({ refunds: [{ id: "r1", status: "FAILED" }] }));
    jest
      .spyOn(AsaasClient.prototype, "getPayment")
      .mockResolvedValue(paymentWithRefunds([{ id: "ref-1", status: "DONE", value: 1900 }]));
    const refundPayment = jest.spyOn(AsaasClient.prototype, "refundPayment");

    await makeService(db).refund("charge-1", { reason: "retry" }, "admin-1", null);

    expect(refundPayment).not.toHaveBeenCalled();
    expect(db.refund.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "r1" },
        data: expect.objectContaining({ status: "DONE", asaasRefundId: "ref-1" }),
      }),
    );
    expect(db.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "REFUNDED" }) }),
    );
  });

  it("falha do gateway no retry mantém PAID e marca o mesmo refund como FAILED", async () => {
    const db = makeDb(makeCharge({ refunds: [{ id: "r1", status: "FAILED" }] }));
    jest.spyOn(AsaasClient.prototype, "getPayment").mockResolvedValue(paymentWithRefunds([]));
    jest.spyOn(AsaasClient.prototype, "refundPayment").mockRejectedValue(new Error("502"));

    await expect(
      makeService(db).refund("charge-1", { reason: "retry" }, "admin-1", null),
    ).rejects.toThrow("não confirmou");

    expect(db.refund.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "r1" },
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
    expect(db.charge.update).not.toHaveBeenCalled();
  });
});
