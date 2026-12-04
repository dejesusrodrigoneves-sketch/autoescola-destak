import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

/** Depois disso o sistema encerra a aula sozinho (decisão do dono). */
const AUTO_CLOSE_MS = 4 * 60 * 60 * 1000;

export type ReportInput = {
  studentId: string;
  performance?: string;
  content?: string;
};

@Injectable()
export class InstructorService {
  private readonly logger = new Logger(InstructorService.name);

  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  private async instructorByUser(userId: string) {
    const db = this.db();
    const instructor = await db.instructor.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!instructor) throw new NotFoundException("Instrutor não encontrado");
    return instructor;
  }

  /**
   * Fecha aulas em andamento que passaram do limite, marcando autoClosed.
   * Roda tambem sob demanda (na leitura), para nao depender do agendador.
   */
  private async autoCloseStale(): Promise<number> {
    const db = this.db();
    const cutoff = new Date(Date.now() - AUTO_CLOSE_MS);

    const stale = await db.lesson.findMany({
      where: { status: "IN_PROGRESS", startedAt: { lt: cutoff } },
      select: { id: true, startedAt: true },
    });

    let closed = 0;

    for (const lesson of stale) {
      if (!lesson.startedAt) continue;
      const endedAt = new Date(lesson.startedAt.getTime() + AUTO_CLOSE_MS);

      await db.lesson.update({
        where: { id: lesson.id },
        data: {
          status: "DONE",
          endedAt,
          attendanceAt: endedAt,
          autoClosed: true,
        },
      });

      closed += 1;
    }

    return closed;
  }

  /** Job periodico: nao depende de ninguem abrir a tela. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async autoCloseJob(): Promise<void> {
    if (!this.prisma.db) return;

    try {
      const closed = await this.autoCloseStale();

      if (closed > 0) {
        this.logger.log(`${closed} aula(s) encerrada(s) automaticamente.`);
      }
    } catch {
      this.logger.error("Falha ao encerrar aulas automaticamente.");
    }
  }

  async lessons(userId: string, from?: string, to?: string) {
    await this.autoCloseStale();

    const db = this.db();
    const instructor = await this.instructorByUser(userId);

    const lessons = await db.lesson.findMany({
      where: {
        instructorId: instructor.id,
        ...(from || to
          ? {
              scheduledAt: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
      },
      orderBy: { scheduledAt: "desc" },
      take: 100,
      select: {
        id: true,
        scheduledAt: true,
        startedAt: true,
        endedAt: true,
        autoClosed: true,
        durationMin: true,
        status: true,
        type: true,
        participants: {
          orderBy: { createdAt: "asc" },
          select: { student: { select: { id: true, user: { select: { name: true } } } } },
        },
        reports: {
          select: {
            studentId: true,
            performance: true,
            content: true,
            updatedAt: true,
          },
        },
      },
    });

    return lessons.map((lesson) => ({
      id: lesson.id,
      scheduledAt: lesson.scheduledAt,
      startedAt: lesson.startedAt,
      endedAt: lesson.endedAt,
      autoClosed: lesson.autoClosed,
      durationMin: lesson.durationMin,
      status: lesson.status,
      type: lesson.type,
      students: lesson.participants.map((participant) => ({
        id: participant.student.id,
        name: participant.student.user.name,
      })),
      reports: lesson.reports,
    }));
  }

  /** Alunos disponíveis para incluir na aula (matrícula ativa). */
  async availableStudents(userId: string) {
    const db = this.db();
    await this.instructorByUser(userId);

    const students = await db.student.findMany({
      where: { enrollments: { some: { status: "ACTIVE" } } },
      orderBy: { user: { name: "asc" } },
      take: 200,
      select: {
        id: true,
        user: { select: { name: true } },
        enrollments: {
          where: { status: "ACTIVE" },
          take: 1,
          select: { plan: { select: { category: true } } },
        },
      },
    });

    return students.map((student) => ({
      id: student.id,
      name: student.user.name,
      category: student.enrollments[0]?.plan.category ?? null,
    }));
  }

  async start(userId: string, lessonId: string, studentIds: string[]) {
    const db = this.db();
    const instructor = await this.instructorByUser(userId);

    const lesson = await db.lesson.findUnique({
      where: { id: lessonId },
      select: {
        id: true,
        instructorId: true,
        status: true,
        enrollment: { select: { studentId: true } },
      },
    });

    if (!lesson) throw new NotFoundException("Aula não encontrada");
    if (lesson.instructorId !== instructor.id) throw new ForbiddenException("Esta aula não é sua");
    if (lesson.status !== "SCHEDULED") {
      throw new ConflictException("Esta aula não está mais agendada");
    }

    // O aluno principal da matrícula entra sempre.
    const ids = Array.from(new Set([lesson.enrollment.studentId, ...studentIds]));

    const withEnrollment = await db.enrollment.findMany({
      where: { studentId: { in: ids }, status: "ACTIVE" },
      select: { studentId: true },
    });

    const enrolled = new Set(withEnrollment.map((row) => row.studentId));
    const missing = ids.filter((id) => !enrolled.has(id));

    if (missing.length > 0) {
      throw new BadRequestException("Aluno sem matrícula ativa na seleção");
    }

    const busy = await db.lesson.findFirst({
      where: {
        status: "IN_PROGRESS",
        id: { not: lessonId },
        participants: { some: { studentId: { in: ids } } },
      },
      select: { id: true },
    });

    if (busy) {
      throw new ConflictException("Um dos alunos já está em outra aula em andamento");
    }

    return db.$transaction(async (tx) => {
      await tx.lessonParticipant.createMany({
        data: ids.map((studentId) => ({ lessonId, studentId })),
        skipDuplicates: true,
      });

      return tx.lesson.update({
        where: { id: lessonId },
        data: {
          status: "IN_PROGRESS",
          startedAt: new Date(),
          startedByUserId: userId,
        },
        select: { id: true, startedAt: true, status: true },
      });
    });
  }

  async finish(userId: string, lessonId: string) {
    const db = this.db();
    const instructor = await this.instructorByUser(userId);

    const lesson = await db.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, instructorId: true, status: true, startedAt: true },
    });

    if (!lesson) throw new NotFoundException("Aula não encontrada");
    if (lesson.instructorId !== instructor.id) throw new ForbiddenException("Esta aula não é sua");
    if (lesson.status !== "IN_PROGRESS") {
      throw new ConflictException("Esta aula não está em andamento");
    }

    const endedAt = new Date();

    const updated = await db.lesson.update({
      where: { id: lessonId },
      data: { status: "DONE", endedAt, attendanceAt: endedAt },
      select: { id: true, endedAt: true, startedAt: true },
    });

    return updated;
  }

  /** Upsert dos relatórios. Tudo é opcional: texto vazio gera relatório vazio. */
  async saveReports(userId: string, lessonId: string, reports: ReportInput[]) {
    const db = this.db();
    const instructor = await this.instructorByUser(userId);

    const lesson = await db.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, instructorId: true, status: true },
    });

    if (!lesson) throw new NotFoundException("Aula não encontrada");
    if (lesson.instructorId !== instructor.id) throw new ForbiddenException("Esta aula não é sua");
    if (lesson.status !== "DONE") {
      throw new ConflictException("Só é possível registrar relatório de aula encerrada");
    }

    const participants = await db.lessonParticipant.findMany({
      where: { lessonId },
      select: { studentId: true },
    });
    const allowed = new Set(participants.map((row) => row.studentId));

    for (const report of reports) {
      if (!allowed.has(report.studentId)) {
        throw new BadRequestException("Aluno não participou desta aula");
      }

      await db.lessonReport.upsert({
        where: { lessonId_studentId: { lessonId, studentId: report.studentId } },
        create: {
          lessonId,
          studentId: report.studentId,
          instructorUserId: userId,
          performance: report.performance ?? null,
          content: report.content?.trim() ?? "",
        },
        update: {
          performance: report.performance ?? null,
          content: report.content?.trim() ?? "",
          instructorUserId: userId,
        },
      });
    }

    return { saved: reports.length };
  }

  /** Avisos que exigem ação do instrutor. */
  async notifications(userId: string) {
    await this.autoCloseStale();

    const db = this.db();
    const instructor = await this.instructorByUser(userId);

    const lessons = await db.lesson.findMany({
      where: {
        instructorId: instructor.id,
        status: "DONE",
        reports: { none: {} },
      },
      orderBy: { endedAt: "desc" },
      take: 20,
      select: {
        id: true,
        endedAt: true,
        autoClosed: true,
        durationMin: true,
        participants: {
          select: { student: { select: { user: { select: { name: true } } } } },
        },
      },
    });

    return lessons.map((lesson) => ({
      lessonId: lesson.id,
      autoClosed: lesson.autoClosed,
      endedAt: lesson.endedAt,
      studentNames: lesson.participants.map((row) => row.student.user.name),
      minutes:
        lesson.endedAt && lesson.autoClosed
          ? Math.round(AUTO_CLOSE_MS / 60000)
          : lesson.durationMin,
    }));
  }
}
