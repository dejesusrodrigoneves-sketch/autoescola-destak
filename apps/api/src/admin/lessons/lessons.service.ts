import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit.service";
import { NotificationsService } from "../../notifications/notifications.service";
import type { CancelLessonDto, CreateLessonDto } from "./lessons.dto";

@Injectable()
export class AdminLessonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  async list(params: {
    from: string | undefined;
    to: string | undefined;
    instructorId: string | undefined;
    status: string | undefined;
  }) {
    const db = this.db();

    const lessons = await db.lesson.findMany({
      ...(params.from || params.to || params.instructorId || params.status
        ? {
            where: {
              ...(params.from || params.to
                ? {
                    scheduledAt: {
                      ...(params.from ? { gte: new Date(params.from) } : {}),
                      ...(params.to ? { lte: new Date(params.to) } : {}),
                    },
                  }
                : {}),
              ...(params.instructorId ? { instructorId: params.instructorId } : {}),
              ...(params.status ? { status: params.status as never } : {}),
            },
          }
        : {}),
      orderBy: { scheduledAt: "asc" },
      take: 200,
      select: {
        id: true,
        scheduledAt: true,
        durationMin: true,
        status: true,
        type: true,
        enrollment: {
          select: {
            id: true,
            student: { select: { id: true, user: { select: { name: true } } } },
          },
        },
        participants: {
          select: { student: { select: { id: true, user: { select: { name: true } } } } },
        },
        instructor: { select: { id: true, name: true } },
        _count: { select: { reports: true } },
      },
    });

    return lessons.map((lesson) => ({
      id: lesson.id,
      scheduledAt: lesson.scheduledAt,
      durationMin: lesson.durationMin,
      status: lesson.status,
      type: lesson.type,
      enrollmentId: lesson.enrollment.id,
      studentId: lesson.enrollment.student.id,
      studentName: lesson.participants.length
        ? lesson.participants.map((row) => row.student.user.name).join(", ")
        : lesson.enrollment.student.user.name,
      participantCount: lesson.participants.length,
      reportCount: lesson._count.reports,
      instructorId: lesson.instructor.id,
      instructorName: lesson.instructor.name,
    }));
  }

  async create(dto: CreateLessonDto, actorUserId: string, ip: string | null) {
    const db = this.db();
    const start = new Date(dto.scheduledAt);

    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException("Data e hora inválidas");
    }

    const duration = dto.durationMin ?? 60;

    const [enrollment, instructor] = await Promise.all([
      db.enrollment.findUnique({
        where: { id: dto.enrollmentId },
        select: {
          id: true,
          status: true,
          studentId: true,
          student: { select: { phone: true, consentWhatsapp: true, user: { select: { name: true } } } },
        },
      }),
      db.instructor.findUnique({
        where: { id: dto.instructorId },
        select: { id: true, active: true, name: true },
      }),
    ]);

    if (!enrollment) throw new NotFoundException("Matrícula não encontrada");
    if (enrollment.status !== "ACTIVE") {
      throw new BadRequestException("A matrícula não está ativa");
    }
    if (!instructor || !instructor.active) {
      throw new NotFoundException("Instrutor não encontrado ou inativo");
    }

    await this.assertNoConflict(dto.instructorId, start, duration);

    const lesson = await db.lesson.create({
      data: {
        enrollmentId: dto.enrollmentId,
        instructorId: dto.instructorId,
        type: dto.type ?? "PRACTICAL",
        scheduledAt: start,
        durationMin: duration,
        status: "SCHEDULED",
      },
    });

    // O aluno da matricula entra como participante desde ja; o instrutor pode
    // incluir mais gente ao iniciar a aula.
    await db.lessonParticipant.create({
      data: { lessonId: lesson.id, studentId: enrollment.studentId },
    });

    await this.audit.record({
      actorUserId,
      action: "LESSON_CREATED",
      entity: "Lesson",
      entityId: lesson.id,
      after: { scheduledAt: start.toISOString(), instructorId: dto.instructorId },
      ip,
    });

    // Aviso de aula agendada para o aluno, se houver consentimento (BR-011).
    try {
      await this.notifications.enqueueLessonEvent(
        { phone: enrollment.student.phone, consentWhatsapp: enrollment.student.consentWhatsapp },
        "LESSON_SCHEDULED",
        {
          aluno: enrollment.student.user.name,
          data: start.toLocaleDateString("pt-BR"),
          hora: start.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
          instrutor: instructor.name,
        },
        lesson.id,
      );
      await this.notifications.processPending();
    } catch {
      // Notificacao nunca bloqueia a operacao principal.
    }

    return lesson;
  }

  /** Dois horarios do mesmo instrutor nao podem se sobrepor (BR-022). */
  private async assertNoConflict(instructorId: string, start: Date, durationMin: number) {
    const db = this.db();
    const end = new Date(start.getTime() + durationMin * 60_000);

    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const sameDay = await db.lesson.findMany({
      where: {
        instructorId,
        scheduledAt: { gte: dayStart, lt: dayEnd },
        status: { in: ["SCHEDULED", "DONE"] },
      },
      select: { scheduledAt: true, durationMin: true },
    });

    const conflict = sameDay.find((lesson) => {
      const lessonStart = lesson.scheduledAt;
      const lessonEnd = new Date(lessonStart.getTime() + lesson.durationMin * 60_000);
      return lessonStart < end && lessonEnd > start;
    });

    if (conflict) {
      throw new ConflictException(
        `Instrutor já tem aula neste horário (${conflict.scheduledAt.toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        })})`,
      );
    }
  }

  async attendance(
    id: string,
    status: "DONE" | "ABSENT",
    actorUserId: string,
    ip: string | null,
  ) {
    const db = this.db();
    const lesson = await db.lesson.findUnique({ where: { id } });

    if (!lesson) throw new NotFoundException("Aula não encontrada");
    if (lesson.status !== "SCHEDULED") {
      throw new ConflictException("Só é possível registrar presença em aula agendada");
    }
    if (lesson.scheduledAt > new Date()) {
      throw new BadRequestException("A aula ainda não começou");
    }

    const updated = await db.lesson.update({
      where: { id },
      data: { status, attendanceAt: new Date(), attendanceByUserId: actorUserId },
    });

    await this.audit.record({
      actorUserId,
      action: status === "DONE" ? "LESSON_DONE" : "LESSON_ABSENT",
      entity: "Lesson",
      entityId: id,
      after: { status },
      ip,
    });

    return updated;
  }

  async cancel(id: string, dto: CancelLessonDto, actorUserId: string, ip: string | null) {
    const db = this.db();
    const lesson = await db.lesson.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        scheduledAt: true,
        enrollment: {
          select: {
            student: {
              select: { phone: true, consentWhatsapp: true, user: { select: { name: true } } },
            },
          },
        },
        instructor: { select: { name: true } },
      },
    });

    if (!lesson) throw new NotFoundException("Aula não encontrada");
    if (lesson.status !== "SCHEDULED") {
      throw new ConflictException("Só é possível cancelar aula agendada");
    }

    const updated = await db.lesson.update({
      where: { id },
      data: { status: "CANCELED", cancelReason: dto.reason },
    });

    await this.audit.record({
      actorUserId,
      action: "LESSON_CANCELED",
      entity: "Lesson",
      entityId: id,
      after: { reason: dto.reason },
      ip,
    });

    try {
      await this.notifications.enqueueLessonEvent(
        {
          phone: lesson.enrollment.student.phone,
          consentWhatsapp: lesson.enrollment.student.consentWhatsapp,
        },
        "LESSON_CANCELED",
        {
          aluno: lesson.enrollment.student.user.name,
          data: lesson.scheduledAt.toLocaleDateString("pt-BR"),
          hora: lesson.scheduledAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
          instrutor: lesson.instructor.name,
          motivo: dto.reason,
        },
        id,
      );
      await this.notifications.processPending();
    } catch {
      // Notificacao nunca bloqueia o cancelamento.
    }

    return updated;
  }
}
