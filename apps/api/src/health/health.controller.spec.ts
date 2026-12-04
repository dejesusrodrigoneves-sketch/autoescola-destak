import type { Response } from "express";
import { HealthController } from "./health.controller";
import type { PrismaService } from "../prisma/prisma.service";

type MockPrisma = Pick<PrismaService, "check" | "schemaReady">;

function mockPrisma(overrides: Partial<MockPrisma> = {}): PrismaService {
  return {
    check: jest.fn(async () => "ok" as const),
    schemaReady: jest.fn(async () => true),
    ...overrides,
  } as unknown as PrismaService;
}

type MockRes = { statusCode: number; status(code: number): MockRes };

function mockRes(): MockRes {
  const res: MockRes = {
    statusCode: 200,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
  };
  return res;
}

describe("HealthController — guard de schema", () => {
  it("200 quando banco ok e schema atualizado", async () => {
    const controller = new HealthController(mockPrisma());
    const res = mockRes();

    const out = await controller.check(res as unknown as Response);

    expect(res.statusCode).toBe(200);
    expect(out.db).toBe("ok");
  });

  it("503 schema-outdated quando a coluna nova ainda nao existe", async () => {
    const controller = new HealthController(
      mockPrisma({ schemaReady: jest.fn(async () => false) }),
    );
    const res = mockRes();

    const out = await controller.check(res as unknown as Response);

    expect(res.statusCode).toBe(503);
    expect(out.db).toBe("schema-outdated");
  });

  it("503 quando o banco está em erro", async () => {
    const controller = new HealthController(
      mockPrisma({ check: jest.fn(async () => "error" as const) }),
    );
    const res = mockRes();

    const out = await controller.check(res as unknown as Response);

    expect(res.statusCode).toBe(503);
    expect(out.db).toBe("error");
  });
});
