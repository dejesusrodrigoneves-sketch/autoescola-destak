import { AdminOverviewService } from "./overview.service";
import type { PrismaService } from "../../prisma/prisma.service";

function makeDb(chargebackPending: number) {
  return {
    student: { count: jest.fn(async () => 0) },
    enrollment: { count: jest.fn(async () => 0) },
    user: { count: jest.fn(async () => 0) },
    charge: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => chargebackPending),
    },
    lesson: { count: jest.fn(async () => 0) },
    notificationLog: { count: jest.fn(async () => 0) },
    plan: { count: jest.fn(async () => 1) },
    siteSetting: { findUnique: jest.fn(async () => ({ value: "5511999999999" })) },
    siteContent: { findUnique: jest.fn(async () => ({ value: "https://img.exemplo/x.png" })) },
  };
}

function makeService(db: ReturnType<typeof makeDb>) {
  return new AdminOverviewService({ db } as unknown as PrismaService);
}

describe("AdminOverviewService — alerta de chargeback", () => {
  it("sinaliza CHARGEBACK_PENDENTE quando há disputa em aberto", async () => {
    const db = makeDb(2);
    const overview = await makeService(db).get();

    expect(db.charge.count).toHaveBeenCalledWith({
      where: { chargebackStatus: { in: ["REQUESTED", "IN_DISPUTE"] } },
    });
    expect(overview.pending).toContain("CHARGEBACK_PENDENTE");
  });

  it("não sinaliza quando não há chargeback pendente", async () => {
    const overview = await makeService(makeDb(0)).get();

    expect(overview.pending).not.toContain("CHARGEBACK_PENDENTE");
  });

  it("overview não expõe dados de cartão nem motivo detalhado", async () => {
    const overview = await makeService(makeDb(1)).get();
    const serialized = JSON.stringify(overview);

    expect(serialized).not.toContain("creditCard");
    expect(serialized).not.toContain("chargebackReason");
  });
});
