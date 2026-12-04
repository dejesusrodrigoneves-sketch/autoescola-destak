import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma, PrismaClient } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit.service";
import type { CreatePlanDto, UpdatePlanDto } from "./plans.dto";

@Injectable()
export class AdminPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  list() {
    return this.db().plan.findMany({
      orderBy: [{ order: "asc" }, { name: "asc" }],
    });
  }

  async create(dto: CreatePlanDto, actorUserId: string, ip: string | null) {
    const plan = await this.db().plan.create({
      data: {
        name: dto.name,
        category: dto.category,
        description: dto.description ?? null,
        priceCents: dto.priceCents,
        maxInstallments: dto.maxInstallments,
        includes: dto.includes,
        active: dto.active ?? true,
        order: dto.order ?? 0,
        createdByUserId: actorUserId,
      },
    });

    await this.audit.record({
      actorUserId,
      action: "PLAN_CREATED",
      entity: "Plan",
      entityId: plan.id,
      after: { name: plan.name, priceCents: plan.priceCents },
      ip,
    });

    return plan;
  }

  async update(id: string, dto: UpdatePlanDto, actorUserId: string, ip: string | null) {
    const db = this.db();
    const current = await db.plan.findUnique({ where: { id } });

    if (!current) {
      throw new NotFoundException("Plano não encontrado");
    }

    const data: Prisma.PlanUncheckedUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.category !== undefined ? { category: dto.category } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.priceCents !== undefined ? { priceCents: dto.priceCents } : {}),
      ...(dto.maxInstallments !== undefined ? { maxInstallments: dto.maxInstallments } : {}),
      ...(dto.includes !== undefined ? { includes: dto.includes } : {}),
      ...(dto.active !== undefined ? { active: dto.active } : {}),
      ...(dto.order !== undefined ? { order: dto.order } : {}),
    };

    const updated = await db.plan.update({ where: { id }, data });

    // Preco mudou? Guarda historico — a matricula existente nao e afetada (BR-002).
    if (dto.priceCents !== undefined && dto.priceCents !== current.priceCents) {
      await db.planPriceHistory.create({
        data: {
          planId: id,
          oldPriceCents: current.priceCents,
          newPriceCents: dto.priceCents,
          changedByUserId: actorUserId,
        },
      });

      await this.audit.record({
        actorUserId,
        action: "PLAN_PRICE_UPDATED",
        entity: "Plan",
        entityId: id,
        before: { priceCents: current.priceCents },
        after: { priceCents: dto.priceCents },
        ip,
      });
    }

    return updated;
  }

  async setStatus(id: string, active: boolean, actorUserId: string, ip: string | null) {
    const db = this.db();
    const current = await db.plan.findUnique({ where: { id } });

    if (!current) {
      throw new NotFoundException("Plano não encontrado");
    }

    const updated = await db.plan.update({ where: { id }, data: { active } });

    await this.audit.record({
      actorUserId,
      action: active ? "PLAN_ACTIVATED" : "PLAN_DEACTIVATED",
      entity: "Plan",
      entityId: id,
      before: { active: current.active },
      after: { active },
      ip,
    });

    return updated;
  }

  async history(id: string) {
    const db = this.db();
    const plan = await db.plan.findUnique({ where: { id }, select: { id: true } });

    if (!plan) {
      throw new NotFoundException("Plano não encontrado");
    }

    return db.planPriceHistory.findMany({
      where: { planId: id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        oldPriceCents: true,
        newPriceCents: true,
        createdAt: true,
        changedBy: { select: { name: true } },
      },
    });
  }
}
