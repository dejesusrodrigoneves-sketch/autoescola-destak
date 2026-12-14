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
import type {
  CreateEnrollmentDto,
  CreateInstructorDto,
  CreateStudentDto,
  UpdateStudentDto,
} from "./students.dto";

@Injectable()
export class AdminStudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  async list(search?: string, includeRemoved = false) {
    const db = this.db();
    const term = search?.trim();

    const searchWhere = term
      ? {
          OR: [
            { user: { name: { contains: term, mode: "insensitive" as const } } },
            { user: { email: { contains: term, mode: "insensitive" as const } } },
            { cpf: { contains: term } },
          ],
        }
      : {};

    // removidos (anonimizados) so aparecem com includeRemoved
    const where = includeRemoved
      ? searchWhere
      : { ...searchWhere, deletedAt: null };

    const students = await db.student.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        cpf: true,
        phone: true,
        notes: true,
        deletedAt: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true, status: true } },
        enrollments: {
          where: { status: "ACTIVE" },
          take: 1,
          select: {
            id: true,
            contractedLessons: true,
            plan: { select: { name: true, category: true } },
          },
        },
      },
    });

    return students.map((student) => ({
      id: student.id,
      cpf: student.cpf,
      phone: student.phone,
      notes: student.notes,
      createdAt: student.createdAt,
      userId: student.user.id,
      name: student.user.name,
      email: student.user.email,
      status: student.user.status,
      enrollment: student.enrollments[0] ?? null,
    }));
  }

  async create(dto: CreateStudentDto, actorUserId: string, ip: string | null) {
    const db = this.db();
    const email = dto.email.trim().toLowerCase();
    const cpf = dto.cpf.replace(/\D/g, "");

    const [emailTaken, cpfTaken] = await Promise.all([
      db.user.findUnique({ where: { email }, select: { id: true } }),
      db.student.findUnique({ where: { cpf }, select: { id: true } }),
    ]);

    if (emailTaken) throw new ConflictException("Já existe uma conta com este e-mail");
    if (cpfTaken) throw new ConflictException("Já existe um aluno com este CPF");

    let plan:
      | { id: string; priceCents: number; active: boolean }
      | null = null;

    if (dto.planId) {
      plan = await db.plan.findUnique({
        where: { id: dto.planId },
        select: { id: true, priceCents: true, active: true },
      });

      if (!plan || !plan.active) {
        throw new NotFoundException("Plano não encontrado ou inativo");
      }
    }

    const created = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: dto.name.trim(),
          email,
          // Sem senha utilizavel: o acesso nasce pelo link de primeiro acesso.
          passwordHash: "pending-first-access",
          role: "STUDENT",
          status: "PENDING",
          mustChangePassword: true,
        },
      });

      const student = await tx.student.create({
        data: {
          userId: user.id,
          cpf,
          phone: dto.phone.replace(/\D/g, ""),
          notes: dto.notes ?? null,
          consentWhatsapp: dto.consentWhatsapp === true,
          consentWhatsappAt: dto.consentWhatsapp === true ? new Date() : null,
          address: dto.address?.trim() || null,
          addressNumber: dto.addressNumber?.trim() || null,
          addressComplement: dto.addressComplement?.trim() || null,
          province: dto.province?.trim() || null,
          postalCode: dto.postalCode?.replace(/\D/g, "") || null,
          city: dto.city?.trim() || null,
          state: dto.state?.trim().toUpperCase() || null,
        },
      });

      if (plan) {
        await tx.enrollment.create({
          data: {
            studentId: student.id,
            planId: plan.id,
            contractedPriceCents: plan.priceCents,
            contractedLessons: dto.contractedLessons ?? 0,
            status: "ACTIVE",
            startedAt: new Date(),
          },
        });
      }

      return { user, student };
    });

    await this.audit.record({
      actorUserId,
      action: "STUDENT_CREATED",
      entity: "Student",
      entityId: created.student.id,
      after: { name: created.user.name, email: created.user.email, cpf },
      ip,
    });

    return { id: created.student.id, userId: created.user.id };
  }

  async update(id: string, dto: UpdateStudentDto, actorUserId: string, ip: string | null) {
    const db = this.db();
    const student = await db.student.findUnique({
      where: { id },
      select: { id: true, userId: true, cpf: true, user: { select: { id: true, name: true, email: true, status: true } } },
    });

    if (!student) throw new NotFoundException("Aluno não encontrado");

    // e-mail e cpf novos precisam ser unicos (409 em duplicidade)
    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();
      const taken = await db.user.findUnique({ where: { email } });
      if (taken && taken.id !== student.userId) {
        throw new ConflictException("Já existe uma conta com este e-mail");
      }
    }
    if (dto.cpf !== undefined) {
      const cpf = dto.cpf.replace(/\D/g, "");
      const taken = await db.student.findUnique({ where: { cpf } });
      if (taken && taken.id !== id) {
        throw new ConflictException("Já existe um aluno com este CPF");
      }
    }

    await db.$transaction(async (tx) => {
      if (dto.name !== undefined || dto.status !== undefined || dto.email !== undefined) {
        await tx.user.update({
          where: { id: student.userId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.email !== undefined ? { email: dto.email.trim().toLowerCase() } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
        });

        // Bloquear ou inativar derruba as sessoes abertas.
        if (dto.status !== undefined && dto.status !== "ACTIVE") {
          await tx.session.updateMany({
            where: { userId: student.userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      }

      if (
        dto.phone !== undefined ||
        dto.notes !== undefined ||
        dto.consentWhatsapp !== undefined ||
        dto.cpf !== undefined ||
        dto.birthDate !== undefined ||
        dto.guardianName !== undefined ||
        dto.guardianCpf !== undefined ||
        dto.guardianConsent !== undefined ||
        dto.address !== undefined ||
        dto.addressNumber !== undefined ||
        dto.addressComplement !== undefined ||
        dto.province !== undefined ||
        dto.postalCode !== undefined ||
        dto.city !== undefined ||
        dto.state !== undefined
      ) {
        await tx.student.update({
          where: { id },
          data: {
            ...(dto.phone !== undefined ? { phone: dto.phone.replace(/\D/g, "") } : {}),
            ...(dto.cpf !== undefined ? { cpf: dto.cpf.replace(/\D/g, "") } : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
            ...(dto.consentWhatsapp !== undefined
              ? {
                  consentWhatsapp: dto.consentWhatsapp,
                  // prova do consentimento (art. 8º, §4º, LGPD)
                  ...(dto.consentWhatsapp ? { consentWhatsappAt: new Date() } : {}),
                }
              : {}),
            ...(dto.birthDate !== undefined ? { birthDate: dto.birthDate ? new Date(dto.birthDate) : null } : {}),
            ...(dto.guardianName !== undefined ? { guardianName: dto.guardianName } : {}),
            ...(dto.guardianCpf !== undefined ? { guardianCpf: dto.guardianCpf.replace(/\D/g, "") || null } : {}),
            ...(dto.guardianConsent === true ? { guardianConsentAt: new Date() } : {}),
            ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
            ...(dto.addressNumber !== undefined ? { addressNumber: dto.addressNumber?.trim() || null } : {}),
            ...(dto.addressComplement !== undefined ? { addressComplement: dto.addressComplement?.trim() || null } : {}),
            ...(dto.province !== undefined ? { province: dto.province?.trim() || null } : {}),
            ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode?.replace(/\D/g, "") || null } : {}),
            ...(dto.city !== undefined ? { city: dto.city?.trim() || null } : {}),
            ...(dto.state !== undefined ? { state: dto.state?.trim().toUpperCase() || null } : {}),
          },
        });
      }

      // art. 14, LGPD: menor de 18 precisa de consentimento do responsavel registrado.
      const current = await tx.student.findUnique({
        where: { id },
        select: { birthDate: true, guardianConsentAt: true },
      });
      if (current?.birthDate) {
        const age = Math.floor(
          (Date.now() - current.birthDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000),
        );
        if (age < 18 && !current.guardianConsentAt) {
          throw new BadRequestException(
            "Aluno menor de 18 anos precisa do consentimento do responsável legal registrado",
          );
        }
      }
    });

    await this.audit.record({
      actorUserId,
      action: "STUDENT_UPDATED",
      entity: "Student",
      entityId: id,
      before: { name: student.user.name, status: student.user.status },
      after: dto,
      ip,
    });

    return { ok: true };
  }

  /**
   * Exclui o cadastro do aluno (LGPD art. 18 + art. 16, II).
   *
   * - Com cobrancas registradas: ANONIMIZA os dados pessoais e mantem os
   *   registros fiscais por 5 anos (obrigacao legal). Retorna mode "anonymized".
   * - Sem cobrancas: apaga tudo de vez (relatorios, aulas, matricula, aluno,
   *   usuario) e revoga as sessoes. Retorna mode "deleted".
   */
  async remove(id: string, actorUserId: string, ip: string | null) {
    const db = this.db();

    const student = await db.student.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        deletedAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });

    if (!student || student.deletedAt) throw new NotFoundException("Aluno não encontrado");

    const chargeCount = await db.charge.count({ where: { studentId: id } });

    if (chargeCount > 0) {
      const anonEmail = `removido-${student.id.slice(0, 8)}@anonimizado.local`;
      const anonCpf = `ANON-${student.id.slice(0, 12)}`;

      await db.$transaction([
        db.user.update({
          where: { id: student.userId },
          data: {
            name: "Titular removido",
            email: anonEmail,
            status: "INACTIVE",
            mustChangePassword: true,
          },
        }),
        db.student.update({
          where: { id },
          data: {
            cpf: anonCpf,
            phone: "",
            notes: null,
            consentWhatsapp: false,
            consentWhatsappAt: null,
            birthDate: null,
            guardianName: null,
            guardianCpf: null,
            guardianConsentAt: null,
            deletedAt: new Date(),
          },
        }),
        db.session.updateMany({
          where: { userId: student.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);

      await this.audit.record({
        actorUserId,
        action: "STUDENT_ANONYMIZED",
        entity: "Student",
        entityId: id,
        before: { name: student.user.name, email: student.user.email },
        after: { mode: "anonymized", fiscalRetentionYears: 5, chargesKept: chargeCount },
        ip,
      });

      return { mode: "anonymized" as const, fiscalRetentionYears: 5, chargesKept: chargeCount };
    }

    // Sem registros fiscais: apaga de vez.
    const enrollmentIds = (
      await db.enrollment.findMany({ where: { studentId: id }, select: { id: true } })
    ).map((row) => row.id);

    await db.$transaction(async (tx) => {
      if (enrollmentIds.length > 0) {
        const lessonIds = (
          await tx.lesson.findMany({
            where: { enrollmentId: { in: enrollmentIds } },
            select: { id: true },
          })
        ).map((row) => row.id);

        if (lessonIds.length > 0) {
          await tx.lessonReport.deleteMany({ where: { lessonId: { in: lessonIds } } });
          await tx.lesson.deleteMany({ where: { id: { in: lessonIds } } });
        }

        await tx.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
      }

      await tx.student.delete({ where: { id } });
      await tx.session.updateMany({
        where: { userId: student.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.user.delete({ where: { id: student.userId } });
    });

    await this.audit.record({
      actorUserId,
      action: "STUDENT_DELETED",
      entity: "Student",
      entityId: id,
      before: { name: student.user.name, email: student.user.email },
      after: { mode: "deleted" },
      ip,
    });

    return { mode: "deleted" as const };
  }

  async createEnrollment(
    dto: CreateEnrollmentDto,
    actorUserId: string,
    ip: string | null,
  ) {
    const db = this.db();

    const [student, plan, active] = await Promise.all([
      db.student.findUnique({
        where: { id: dto.studentId },
        select: { id: true, user: { select: { status: true } } },
      }),
      db.plan.findUnique({
        where: { id: dto.planId },
        select: { id: true, priceCents: true, active: true, category: true },
      }),
      db.enrollment.findFirst({
        where: { studentId: dto.studentId, status: "ACTIVE" },
        select: { id: true },
      }),
    ]);

    if (!student) throw new NotFoundException("Aluno não encontrado");
    if (!plan || !plan.active) throw new NotFoundException("Plano não encontrado ou inativo");
    if (active) throw new ConflictException("Este aluno já tem matrícula ativa");

    const enrollment = await db.enrollment.create({
      data: {
        studentId: dto.studentId,
        planId: dto.planId,
        contractedPriceCents: plan.priceCents,
        contractedLessons: dto.contractedLessons,
        status: "ACTIVE",
        startedAt: new Date(),
      },
    });

    await this.audit.record({
      actorUserId,
      action: "ENROLLMENT_CREATED",
      entity: "Enrollment",
      entityId: enrollment.id,
      after: { planId: plan.id, contractedLessons: dto.contractedLessons },
      ip,
    });

    return enrollment;
  }

  async listInstructors() {
    return this.db().instructor.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        phone: true,
        active: true,
        userId: true,
        user: { select: { email: true, status: true } },
      },
    });
  }

  async createInstructor(dto: CreateInstructorDto, actorUserId: string, ip: string | null) {
    const db = this.db();
    const email = dto.email.trim().toLowerCase();

    const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (taken) throw new ConflictException("Já existe uma conta com este e-mail");

    const created = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: dto.name.trim(),
          email,
          passwordHash: "pending-first-access",
          role: "INSTRUCTOR",
          status: "PENDING",
          mustChangePassword: true,
        },
      });

      const instructor = await tx.instructor.create({
        data: {
          userId: user.id,
          name: dto.name.trim(),
          phone: dto.phone ?? null,
        },
      });

      return { user, instructor };
    });

    await this.audit.record({
      actorUserId,
      action: "INSTRUCTOR_CREATED",
      entity: "Instructor",
      entityId: created.instructor.id,
      after: { name: created.user.name, email },
      ip,
    });

    return { id: created.instructor.id, userId: created.user.id };
  }
}
