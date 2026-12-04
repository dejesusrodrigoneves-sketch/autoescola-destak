import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { ContentSection, PrismaClient } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit.service";

export type UpdateContentInput = { value: string };

@Injectable()
export class AdminContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  async list(section?: string) {
    const db = this.db();

    const blocks = await db.siteContent.findMany({
      ...(section ? { where: { section: section as ContentSection } } : {}),
      orderBy: [{ section: "asc" }, { key: "asc" }],
    });

    return blocks.map((block) => ({
      id: block.id,
      key: block.key,
      section: block.section,
      type: block.type,
      value: block.value,
      maxLength: block.maxLength,
      required: block.required,
      updatedAt: block.updatedAt,
    }));
  }

  async update(key: string, input: UpdateContentInput, actorUserId: string, ip: string | null) {
    const db = this.db();
    const current = await db.siteContent.findUnique({ where: { key } });

    if (!current) {
      throw new NotFoundException("Bloco de conteúdo não encontrado");
    }

    const value = input.value.trim();

    if (current.required && value.length === 0) {
      throw new BadRequestException("Este bloco é obrigatório e não pode ficar vazio");
    }

    if (value.length > current.maxLength) {
      throw new BadRequestException(
        `O texto passou do limite de ${current.maxLength} caracteres`,
      );
    }

    const updated = await db.siteContent.update({
      where: { key },
      data: { value, updatedByUserId: actorUserId },
    });

    await db.siteContentRevision.create({
      data: {
        siteContentId: current.id,
        oldValue: current.value,
        newValue: value,
        changedByUserId: actorUserId,
      },
    });

    await this.audit.record({
      actorUserId,
      action: "CONTENT_UPDATED",
      entity: "SiteContent",
      entityId: current.id,
      before: { value: current.value },
      after: { value },
      ip,
    });

    return {
      key: updated.key,
      value: updated.value,
      updatedAt: updated.updatedAt,
    };
  }

  async revisions(key: string) {
    const db = this.db();
    const block = await db.siteContent.findUnique({ where: { key }, select: { id: true } });

    if (!block) {
      throw new NotFoundException("Bloco de conteúdo não encontrado");
    }

    return db.siteContentRevision.findMany({
      where: { siteContentId: block.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        oldValue: true,
        newValue: true,
        createdAt: true,
        changedBy: { select: { name: true } },
      },
    });
  }
}
