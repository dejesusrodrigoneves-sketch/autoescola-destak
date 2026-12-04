import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

export type AdminOverview = {
  studentsTotal: number;
  studentsEnrolled: number;
  studentsAwaitingAccess: number;
  overdueCents: number;
  overdueCount: number;
  openChargesCount: number;
  lessonsToday: number;
  failedNotifications: number;
  pending: string[];
};

@Injectable()
export class AdminOverviewService {
  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  async get(): Promise<AdminOverview> {
    const db = this.db();

    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const [
      studentsTotal,
      studentsEnrolled,
      studentsAwaitingAccess,
      openCharges,
      lessonsToday,
      failedNotifications,
      chargebackPending,
      activePlans,
      schoolWhatsapp,
      logoBlock,
      heroImageBlock,
    ] = await Promise.all([
      db.student.count(),
      db.enrollment.count({ where: { status: "ACTIVE" } }),
      db.user.count({ where: { role: "STUDENT", status: "PENDING" } }),
      db.charge.findMany({
        where: { status: { in: ["PENDING", "OVERDUE"] } },
        select: { amountCents: true, status: true },
      }),
      db.lesson.count({
        where: { scheduledAt: { gte: dayStart, lt: dayEnd } },
      }),
      db.notificationLog.count({ where: { status: "FAILED" } }),
      db.charge.count({ where: { chargebackStatus: { in: ["REQUESTED", "IN_DISPUTE"] } } }),
      db.plan.count({ where: { active: true } }),
      db.siteSetting.findUnique({ where: { key: "school.whatsapp" } }),
      db.siteContent.findUnique({ where: { key: "logo.url" } }),
      db.siteContent.findUnique({ where: { key: "hero.image" } }),
    ]);

    const overdue = openCharges.filter((charge) => charge.status === "OVERDUE");
    const overdueCents = overdue.reduce((acc, charge) => acc + charge.amountCents, 0);

    const pending: string[] = [];

    const whatsapp = schoolWhatsapp?.value;
    if (typeof whatsapp !== "string" || whatsapp.replace(/\D/g, "").length < 12) {
      pending.push("WHATSAPP_ESCOLA_NAO_CONFIGURADO");
    }
    if (activePlans === 0) pending.push("NENHUM_PLANO_ATIVO");
    const logoUrl = typeof logoBlock?.value === "string" ? logoBlock.value.trim() : "";
    const heroImage = typeof heroImageBlock?.value === "string" ? heroImageBlock.value.trim() : "";
    if (!logoUrl || !heroImage) pending.push("CONTEUDO_SITE_PENDENTE");
    if (overdue.length > 0) pending.push("COBRANCAS_VENCIDAS");
    if (studentsAwaitingAccess > 0) pending.push("ALUNOS_AGUARDANDO_ACESSO");
    if (failedNotifications > 0) pending.push("NOTIFICACOES_FALHARAM");
    if (chargebackPending > 0) pending.push("CHARGEBACK_PENDENTE");

    return {
      studentsTotal,
      studentsEnrolled,
      studentsAwaitingAccess,
      overdueCents,
      overdueCount: overdue.length,
      openChargesCount: openCharges.length,
      lessonsToday,
      failedNotifications,
      pending,
    };
  }
}
