import { MeService } from "./me.service";
import type { PrismaService } from "../prisma/prisma.service";

const student = {
  id: "student-1",
  cpf: "12345678901",
  phone: "21999999999",
  user: { name: "Aluna Teste", email: "aluna@example.com" },
};

function makeService(db: Record<string, unknown>) {
  const prisma = { db } as unknown as PrismaService;
  return new MeService(prisma);
}

describe("MeService.lessons", () => {
  it("devolve o relatório do próprio aluno", async () => {
    const service = makeService({
      student: { findUnique: jest.fn(async () => student) },
      lesson: {
        findMany: jest.fn(async () => [
          {
            id: "lesson-1",
            scheduledAt: new Date("2026-11-12T17:00:00Z"),
            startedAt: new Date("2026-11-12T17:05:00Z"),
            endedAt: new Date("2026-11-12T18:00:00Z"),
            durationMin: 60,
            status: "DONE",
            type: "PRACTICAL",
            cancelReason: null,
            instructor: { name: "Carlos" },
            reports: [{ content: "Boa evolução", performance: "EVOLUINDO" }],
          },
        ]),
      },
    });

    const lessons = await service.lessons("user-1");

    expect(lessons).toHaveLength(1);
    expect(lessons[0]?.report?.content).toBe("Boa evolução");
    expect(lessons[0]?.instructorName).toBe("Carlos");
  });

  it("devolve report nulo quando a aula não tem relatório", async () => {
    const service = makeService({
      student: { findUnique: jest.fn(async () => student) },
      lesson: {
        findMany: jest.fn(async () => [
          {
            id: "lesson-2",
            scheduledAt: new Date("2026-11-12T17:00:00Z"),
            startedAt: null,
            endedAt: null,
            durationMin: 60,
            status: "SCHEDULED",
            type: "PRACTICAL",
            cancelReason: null,
            instructor: { name: "Carlos" },
            reports: [],
          },
        ]),
      },
    });

    const lessons = await service.lessons("user-1");

    expect(lessons[0]?.report).toBeNull();
  });
});

describe("MeService.summary", () => {
  it("devolve resumo sem matrícula quando o aluno não tem matrícula ativa", async () => {
    const service = makeService({
      student: { findUnique: jest.fn(async () => student) },
      enrollment: { findFirst: jest.fn(async () => null) },
    });

    const summary = await service.summary("user-1");

    expect(summary.enrollment).toBeNull();
    expect(summary.counts.contracted).toBe(0);
  });
});
