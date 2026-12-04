import { Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function parseRange(from?: string, to?: string): { from: Date; to: Date } {
  const toDate = to ? new Date(to) : new Date();
  const fromDate = from ? new Date(from) : new Date(toDate.getTime() - 30 * 24 * 60 * 60 * 1000);

  return { from: fromDate, to: toDate };
}

@Injectable()
export class AdminReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  /** Detalhe do aluno: dados, matricula ativa, aulas e progresso. */
  async studentDetail(id: string) {
    const db = this.db();

    const student = await db.student.findUnique({
      where: { id },
      select: {
        id: true,
        cpf: true,
        phone: true,
        consentWhatsapp: true,
        notes: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true, status: true } },
        enrollments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            contractedLessons: true,
            contractedPriceCents: true,
            startedAt: true,
            plan: { select: { name: true, category: true } },
          },
        },
      },
    });

    if (!student) throw new NotFoundException("Aluno não encontrado");

    const enrollmentIds = student.enrollments.map((enrollment) => enrollment.id);

    const lessons = enrollmentIds.length
      ? await db.lesson.findMany({
          where: { enrollmentId: { in: enrollmentIds } },
          orderBy: { scheduledAt: "desc" },
          take: 200,
          select: {
            id: true,
            scheduledAt: true,
            startedAt: true,
            endedAt: true,
            durationMin: true,
            status: true,
            type: true,
            cancelReason: true,
            instructor: { select: { name: true } },
            reports: { select: { studentId: true, performance: true, content: true } },
          },
        })
      : [];

    return {
      id: student.id,
      cpf: student.cpf,
      phone: student.phone,
      consentWhatsapp: student.consentWhatsapp,
      notes: student.notes,
      createdAt: student.createdAt,
      user: student.user,
      enrollments: student.enrollments,
      lessons: lessons.map((lesson) => ({
        ...lesson,
        instructorName: lesson.instructor.name,
      })),
    };
  }

  /** Totais de progresso no periodo. */
  async progress(studentId: string, from?: string, to?: string) {
    const db = this.db();
    const { from: fromDate, to: toDate } = parseRange(from, to);

    const enrollment = await db.enrollment.findFirst({
      where: { studentId, status: "ACTIVE" },
      select: { id: true, contractedLessons: true },
    });

    if (!enrollment) {
      return { contracted: 0, done: 0, absent: 0, scheduled: 0, remaining: 0, from: fromDate, to: toDate };
    }

    const [done, absent, scheduled] = await Promise.all([
      db.lesson.count({
        where: {
          enrollmentId: enrollment.id,
          status: "DONE",
          scheduledAt: { gte: fromDate, lte: toDate },
        },
      }),
      db.lesson.count({
        where: {
          enrollmentId: enrollment.id,
          status: "ABSENT",
          scheduledAt: { gte: fromDate, lte: toDate },
        },
      }),
      db.lesson.count({
        where: {
          enrollmentId: enrollment.id,
          status: "SCHEDULED",
          scheduledAt: { gte: fromDate, lte: toDate },
        },
      }),
    ]);

    return {
      contracted: enrollment.contractedLessons,
      done,
      absent,
      scheduled,
      remaining: Math.max(0, enrollment.contractedLessons - done),
      from: fromDate,
      to: toDate,
    };
  }

  /**
   * Horas por dia da semana (Q-05: vem de aulas com presenca registrada).
   * Usa o tempo real (endedAt - startedAt) quando existe; senao, a duracao prevista.
   */
  async weeklyStudy(studentId: string, from?: string, to?: string) {
    const db = this.db();
    const { from: fromDate, to: toDate } = parseRange(from, to);

    const enrollments = await db.enrollment.findMany({
      where: { studentId },
      select: { id: true },
    });

    const ids = enrollments.map((row) => row.id);

    if (ids.length === 0) {
      return { days: WEEKDAYS.map((label, weekday) => ({ weekday, label, minutes: 0 })) };
    }

    const lessons = await db.lesson.findMany({
      where: {
        enrollmentId: { in: ids },
        status: "DONE",
        scheduledAt: { gte: fromDate, lte: toDate },
      },
      select: { scheduledAt: true, startedAt: true, endedAt: true, durationMin: true },
    });

    const minutesByDay = new Array(7).fill(0);

    for (const lesson of lessons) {
      const weekday = lesson.scheduledAt.getDay();

      const realMinutes =
        lesson.startedAt && lesson.endedAt
          ? Math.round((lesson.endedAt.getTime() - lesson.startedAt.getTime()) / 60000)
          : lesson.durationMin;

      minutesByDay[weekday] += realMinutes;
    }

    return {
      days: WEEKDAYS.map((label, weekday) => ({
        weekday,
        label,
        minutes: minutesByDay[weekday] ?? 0,
      })),
      from: fromDate,
      to: toDate,
    };
  }
}
