import { Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class MeService {
  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  private async studentByUser(userId: string) {
    const db = this.db();
    const student = await db.student.findUnique({
      where: { userId },
      select: {
        id: true,
        cpf: true,
        phone: true,
        user: { select: { name: true, email: true } },
      },
    });

    if (!student) throw new NotFoundException("Aluno não encontrado");
    return student;
  }

  async summary(userId: string) {
    const db = this.db();
    const student = await this.studentByUser(userId);

    const enrollment = await db.enrollment.findFirst({
      where: { studentId: student.id, status: "ACTIVE" },
      select: {
        id: true,
        contractedLessons: true,
        contractedPriceCents: true,
        plan: { select: { name: true, category: true } },
      },
    });

    if (!enrollment) {
      return {
        student: { name: student.user.name, cpf: student.cpf, phone: student.phone },
        enrollment: null,
        nextLesson: null,
        counts: { done: 0, absent: 0, scheduled: 0, contracted: 0 },
      };
    }

    const [nextLesson, done, absent, scheduled] = await Promise.all([
      db.lesson.findFirst({
        where: { enrollmentId: enrollment.id, status: "SCHEDULED", scheduledAt: { gte: new Date() } },
        orderBy: { scheduledAt: "asc" },
        select: { id: true, scheduledAt: true, durationMin: true, instructor: { select: { name: true } } },
      }),
      db.lesson.count({ where: { participants: { some: { studentId: student.id } }, status: "DONE" } }),
      db.lesson.count({ where: { participants: { some: { studentId: student.id } }, status: "ABSENT" } }),
      db.lesson.count({ where: { participants: { some: { studentId: student.id } }, status: "SCHEDULED" } }),
    ]);

    return {
      student: { name: student.user.name, cpf: student.cpf, phone: student.phone },
      enrollment,
      nextLesson,
      counts: {
        done,
        absent,
        scheduled,
        contracted: enrollment.contractedLessons,
      },
    };
  }

  async lessons(userId: string) {
    const db = this.db();
    const student = await this.studentByUser(userId);

    const lessons = await db.lesson.findMany({
      where: { participants: { some: { studentId: student.id } } },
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
        reports: {
          where: { studentId: student.id },
          take: 1,
          select: { content: true, performance: true, updatedAt: true },
        },
      },
    });

    return lessons.map((lesson) => ({
      id: lesson.id,
      scheduledAt: lesson.scheduledAt,
      startedAt: lesson.startedAt,
      endedAt: lesson.endedAt,
      durationMin: lesson.durationMin,
      status: lesson.status,
      type: lesson.type,
      cancelReason: lesson.cancelReason,
      instructorName: lesson.instructor.name,
      report: lesson.reports[0] ?? null,
    }));
  }

  /** Cobranças do aluno: pendentes e pagas (FR-012). */
  async charges(userId: string) {
    const db = this.db();
    const student = await this.studentByUser(userId);

    const charges = await db.charge.findMany({
      where: { studentId: student.id },
      orderBy: [{ status: "asc" }, { dueDate: "desc" }],
      take: 100,
      select: {
        id: true,
        publicToken: true,
        kind: true,
        method: true,
        status: true,
        amountCents: true,
        installments: true,
        dueDate: true,
        paidAt: true,
        invoiceUrl: true,
        planId: true,
        description: true,
      },
    });

    const planIds = Array.from(
      new Set(charges.map((charge) => charge.planId).filter((id): id is string => Boolean(id))),
    );

    const plans = planIds.length
      ? await db.plan.findMany({
          where: { id: { in: planIds } },
          select: { id: true, name: true },
        })
      : [];

    const planName = new Map(plans.map((plan) => [plan.id, plan.name]));

    return charges.map((charge) => ({
      id: charge.id,
      publicToken: charge.publicToken,
      kind: charge.kind,
      method: charge.method,
      status: charge.status,
      amountCents: charge.amountCents,
      installments: charge.installments,
      dueDate: charge.dueDate,
      paidAt: charge.paidAt,
      invoiceUrl: charge.invoiceUrl,
      description:
        charge.description ??
        (charge.planId ? (planName.get(charge.planId) ?? null) : null) ??
        "Cobrança",
    }));
  }
}
