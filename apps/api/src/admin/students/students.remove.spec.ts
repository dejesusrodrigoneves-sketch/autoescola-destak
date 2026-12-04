import { AdminStudentsService } from "./students.service";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuditService } from "../audit.service";

type MockDb = {
  student: { findUnique: jest.Mock; update?: jest.Mock; delete?: jest.Mock };
  charge: { count: jest.Mock };
  enrollment?: { findMany: jest.Mock };
  $transaction: jest.Mock;
  user: { update?: jest.Mock; delete?: jest.Mock };
  session: { updateMany: jest.Mock };
};

function makeService(db: MockDb) {
  const prisma = { db } as unknown as PrismaService;
  const audit = { record: jest.fn(async () => undefined) } as unknown as AuditService;
  return new AdminStudentsService(prisma, audit);
}

const baseStudent = {
  id: "s1",
  userId: "u1",
  deletedAt: null,
  user: { id: "u1", name: "Camila", email: "camila@email.com" },
};

describe("AdminStudentsService.remove (LGPD)", () => {
  it("anonimiza quando ha cobrancas (mantem registros fiscais)", async () => {
    const db: MockDb = {
      student: {
        findUnique: jest.fn(async () => baseStudent),
        update: jest.fn(async () => undefined),
      },
      charge: { count: jest.fn(async () => 2) },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
      user: { update: jest.fn(async () => undefined) },
      session: { updateMany: jest.fn(async () => undefined) },
    };
    const result = await makeService(db).remove("s1", "admin1", null);

    expect(result.mode).toBe("anonymized");
    expect(result).toMatchObject({ fiscalRetentionYears: 5 });
    expect(db.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Titular removido", status: "INACTIVE" }),
      }),
    );
    expect(db.student.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
          cpf: expect.stringMatching(/^ANON-/),
        }),
      }),
    );
  });

  it("apaga de vez quando nao ha cobrancas", async () => {
    const deleted: string[] = [];
    const studentDelete = jest.fn(async () => {
      deleted.push("student");
    });
    const userDelete = jest.fn(async () => {
      deleted.push("user");
    });

    const db: MockDb = {
      student: {
        findUnique: jest.fn(async () => baseStudent),
        delete: studentDelete,
      },
      charge: { count: jest.fn(async () => 0) },
      enrollment: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (fn: (tx: Record<string, unknown>) => Promise<unknown>) =>
        fn({
          enrollment: { deleteMany: jest.fn(async () => undefined) },
          lesson: { findMany: jest.fn(async () => []) },
          lessonReport: { deleteMany: jest.fn(async () => undefined) },
          student: { delete: studentDelete },
          session: { updateMany: jest.fn(async () => undefined) },
          user: { delete: userDelete },
        }),
      ),
      session: { updateMany: jest.fn(async () => undefined) },
      user: { delete: userDelete },
    };

    const result = await makeService(db).remove("s1", "admin1", null);

    expect(result.mode).toBe("deleted");
    expect(deleted).toContain("student");
    expect(deleted).toContain("user");
  });

  it("404 quando aluno nao existe ou ja foi removido", async () => {
    const db: MockDb = {
      student: { findUnique: jest.fn(async () => null) },
      charge: { count: jest.fn() },
      $transaction: jest.fn(),
      user: {},
      session: { updateMany: jest.fn() },
    };

    await expect(makeService(db).remove("x", "a", null)).rejects.toThrow("Aluno não encontrado");
  });
});
