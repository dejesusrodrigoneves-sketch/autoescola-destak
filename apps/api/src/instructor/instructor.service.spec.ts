import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { InstructorService } from "./instructor.service";
import type { PrismaService } from "../prisma/prisma.service";

const instructor = { id: "inst-1" };
const fiveHoursAgo = new Date(Date.now() - 5 * 60 * 60 * 1000);

function makeService(db: Record<string, unknown>) {
  const prisma = { db } as unknown as PrismaService;
  return new InstructorService(prisma);
}

function baseDb(overrides: Record<string, unknown> = {}) {
  const db: Record<string, unknown> = {
    instructor: { findUnique: jest.fn(async () => instructor) },
    lesson: {
      findUnique: jest.fn(),
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async () => ({})),
    },
    lessonParticipant: {
      createMany: jest.fn(async () => ({ count: 0 })),
      create: jest.fn(async () => ({})),
      findMany: jest.fn(async () => []),
    },
    lessonReport: { upsert: jest.fn(async () => ({})) },
    enrollment: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(async (callback: (tx: unknown) => unknown) => callback(db)),
    ...overrides,
  };

  return db;
}

describe("InstructorService.start", () => {
  it("recusa aula de outro instrutor", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: "outro",
      status: "SCHEDULED",
      enrollment: { studentId: "student-1" },
    }));

    const service = makeService(db);

    await expect(service.start("user-1", "lesson-1", [])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("recusa aluno que já está em outra aula em andamento", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: instructor.id,
      status: "SCHEDULED",
      enrollment: { studentId: "student-1" },
    }));
    (db.enrollment as { findMany: jest.Mock }).findMany = jest.fn(async () => [
      { studentId: "student-1" },
    ]);
    (db.lesson as { findFirst: jest.Mock }).findFirst = jest.fn(async () => ({
      id: "lesson-2",
    }));

    const service = makeService(db);

    await expect(service.start("user-1", "lesson-1", [])).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("recusa aluno sem matrícula ativa", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: instructor.id,
      status: "SCHEDULED",
      enrollment: { studentId: "student-1" },
    }));
    (db.enrollment as { findMany: jest.Mock }).findMany = jest.fn(async () => []);

    const service = makeService(db);

    await expect(service.start("user-1", "lesson-1", [])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("grava participantes e inicia a aula", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: instructor.id,
      status: "SCHEDULED",
      enrollment: { studentId: "student-1" },
    }));
    (db.enrollment as { findMany: jest.Mock }).findMany = jest.fn(async () => [
      { studentId: "student-1" },
      { studentId: "student-2" },
    ]);

    const service = makeService(db);
    await service.start("user-1", "lesson-1", ["student-2"]);

    expect(
      (db.lessonParticipant as { createMany: jest.Mock }).createMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          { lessonId: "lesson-1", studentId: "student-1" },
          { lessonId: "lesson-1", studentId: "student-2" },
        ],
      }),
    );
  });
});

describe("InstructorService.finish", () => {
  it("recusa aula que não está em andamento", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: instructor.id,
      status: "SCHEDULED",
      startedAt: null,
    }));

    const service = makeService(db);

    await expect(service.finish("user-1", "lesson-1")).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe("InstructorService.saveReports", () => {
  it("recusa relatório de aluno que não participou", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: instructor.id,
      status: "DONE",
    }));
    (db.lessonParticipant as { findMany: jest.Mock }).findMany = jest.fn(async () => [
      { studentId: "student-1" },
    ]);

    const service = makeService(db);

    await expect(
      service.saveReports("user-1", "lesson-1", [{ studentId: "student-9" }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("aceita relatório vazio (opcional)", async () => {
    const db = baseDb();
    (db.lesson as { findUnique: jest.Mock }).findUnique = jest.fn(async () => ({
      id: "lesson-1",
      instructorId: instructor.id,
      status: "DONE",
    }));
    (db.lessonParticipant as { findMany: jest.Mock }).findMany = jest.fn(async () => [
      { studentId: "student-1" },
    ]);

    const service = makeService(db);
    await service.saveReports("user-1", "lesson-1", [{ studentId: "student-1" }]);

    expect((db.lessonReport as { upsert: jest.Mock }).upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ content: "", studentId: "student-1" }),
      }),
    );
  });
});

describe("InstructorService.autoCloseJob", () => {
  it("encerra aula que passou de 4 horas e marca autoClosed", async () => {
    const update = jest.fn(async () => ({}));
    const db = baseDb();
    (db.lesson as { findMany: jest.Mock }).findMany = jest.fn(async () => [
      { id: "lesson-1", startedAt: fiveHoursAgo },
    ]);
    (db.lesson as { update: jest.Mock }).update = update;

    const service = makeService(db);
    await service.autoCloseJob();

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lesson-1" },
        data: expect.objectContaining({ status: "DONE", autoClosed: true }),
      }),
    );
  });

  it("não faz nada sem banco configurado", async () => {
    const service = makeService({} as Record<string, unknown>);
    (service as unknown as { prisma: { db: null } }).prisma = { db: null };

    await expect(service.autoCloseJob()).resolves.toBeUndefined();
  });
});
