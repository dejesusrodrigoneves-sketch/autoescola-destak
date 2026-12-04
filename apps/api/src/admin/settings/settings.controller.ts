import { Body, Controller, Get, Patch, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit.service";

/** Chaves que o admin pode editar. Lista fechada (Q-06 / premissa P-05). */
const EDITABLE_KEYS = new Set([
  "contact.whatsapp",
  "contact.phone",
  "contact.email",
  "contact.addressLine1",
  "contact.addressLine2",
  "contact.hours",
  "social.instagram",
  "institution.legalName",
  "institution.cnpj",
  "institution.accreditation",
  // dados legais usados nas paginas /privacidade e /termos (Q-25 respondida)
  "legal.dpoEmail",
  "legal.foroCity",
  "seo.title",
  "seo.description",
  // destino das notificacoes WhatsApp da escola + template
  "school.whatsapp",
  "school.whatsappTemplate",
  // instancia da Evolution criada pelo painel (so admin; ver /admin/whatsapp)
  "evolution.instance",
  // templates dos avisos de aula (sobrescrevem os padrao)
  "notify.lesson_scheduled",
  "notify.lesson_canceled",
]);

@Controller("admin/settings")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list() {
    const db = this.prisma.db;
    if (!db) return [];

    const rows = await db.siteSetting.findMany({
      where: { key: { in: [...EDITABLE_KEYS] } },
      orderBy: { key: "asc" },
    });

    return rows.map((row) => ({ key: row.key, value: row.value, updatedAt: row.updatedAt }));
  }

  @Patch()
  async update(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    const db = this.prisma.db;
    if (!db) return { updated: 0 };

    const entries = Object.entries(body).filter(([key]) => EDITABLE_KEYS.has(key));
    let updated = 0;

    for (const [key, rawValue] of entries) {
      const value = rawValue === null || rawValue === "" ? null : String(rawValue).slice(0, 500);

      await db.siteSetting.upsert({
        where: { key },
        create: { key, value: value ?? "", updatedByUserId: user.id },
        update: { value: value ?? "", updatedByUserId: user.id },
      });

      await this.audit.record({
        actorUserId: user.id,
        action: "SETTING_UPDATED",
        entity: "SiteSetting",
        entityId: key,
        after: { value },
        ip: request.ip ?? null,
      });

      updated += 1;
    }

    return { updated };
  }
}
