import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit.service";

export type CarouselKind = "TESTIMONIALS" | "APPROVED_PHOTOS";

export type CreateCarouselItemInput = {
  carousel: CarouselKind;
  mediaType?: "FOTO" | "VIDEO";
  studentName?: string;
  category?: string;
  text?: string;
  imageUrl?: string;
  imageAlt?: string;
  consentImage?: boolean;
  published?: boolean;
  order?: number;
};

export type UpdateCarouselItemInput = Partial<CreateCarouselItemInput>;

@Injectable()
export class AdminCarouselService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  private validate(input: CreateCarouselItemInput | UpdateCarouselItemInput): void {
    // Regra BR-012: publicar com midia exige autorizacao de imagem registrada.
    const willHaveMedia =
      "imageUrl" in input ? Boolean(input.imageUrl) : undefined;

    if (willHaveMedia) {
      // so valida no create/update completo; no patch parcial, valida no nivel do registro final
    }
  }

  async list(carousel?: CarouselKind) {
    return this.db().carouselItem.findMany({
      ...(carousel ? { where: { carousel } } : {}),
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
    });
  }

  async create(input: CreateCarouselItemInput, actorUserId: string, ip: string | null) {
    const db = this.db();

    if (input.carousel === "TESTIMONIALS" && !(input.text ?? "").trim()) {
      throw new BadRequestException("Depoimento precisa de texto");
    }

    if (input.carousel === "APPROVED_PHOTOS" && !input.imageUrl) {
      throw new BadRequestException("Foto/vídeo precisa do arquivo enviado (imageUrl)");
    }

    if (input.imageUrl && input.published && !input.consentImage) {
      throw new BadRequestException(
        "Para publicar com foto/vídeo é preciso registrar a autorização de uso de imagem",
      );
    }

    if (input.imageUrl && input.mediaType === "FOTO" && !(input.imageAlt ?? "").trim()) {
      throw new BadRequestException("Foto publicada precisa de texto alternativo (alt)");
    }

    const item = await db.carouselItem.create({
      data: {
        carousel: input.carousel,
        mediaType: input.mediaType ?? "FOTO",
        studentName: input.studentName ?? null,
        category: input.category ?? null,
        text: input.text ?? null,
        imageUrl: input.imageUrl ?? null,
        imageAlt: input.imageAlt ?? null,
        consentImage: input.consentImage ?? false,
        ...(input.consentImage ? { consentImageAt: new Date() } : {}),
        published: input.published ?? false,
        order: input.order ?? 0,
      },
    });

    await this.audit.record({
      actorUserId,
      action: "CAROUSEL_ITEM_CREATED",
      entity: "CarouselItem",
      entityId: item.id,
      after: { carousel: item.carousel, published: item.published },
      ip,
    });

    return item;
  }

  async update(
    id: string,
    input: UpdateCarouselItemInput,
    actorUserId: string,
    ip: string | null,
  ) {
    const db = this.db();
    const current = await db.carouselItem.findUnique({ where: { id } });

    if (!current) throw new NotFoundException("Item não encontrado");

    const next = {
      imageUrl: input.imageUrl !== undefined ? input.imageUrl : current.imageUrl,
      mediaType: input.mediaType ?? current.mediaType,
      consentImage:
        input.consentImage !== undefined ? input.consentImage : current.consentImage,
      published: input.published !== undefined ? input.published : current.published,
      imageAlt: input.imageAlt !== undefined ? input.imageAlt : current.imageAlt,
    };

    if (next.imageUrl && next.published && !next.consentImage) {
      throw new BadRequestException(
        "Para publicar com foto/vídeo é preciso registrar a autorização de uso de imagem",
      );
    }

    if (
      next.imageUrl &&
      next.mediaType === "FOTO" &&
      next.published &&
      !(next.imageAlt ?? "").trim()
    ) {
      throw new BadRequestException("Foto publicada precisa de texto alternativo (alt)");
    }

    const updated = await db.carouselItem.update({
      where: { id },
      data: {
        ...(input.carousel !== undefined ? { carousel: input.carousel } : {}),
        ...(input.mediaType !== undefined ? { mediaType: input.mediaType } : {}),
        ...(input.studentName !== undefined ? { studentName: input.studentName } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
        ...(input.imageAlt !== undefined ? { imageAlt: input.imageAlt } : {}),
        ...(input.consentImage !== undefined ? { consentImage: input.consentImage } : {}),
        ...(input.consentImage ? { consentImageAt: new Date() } : {}),
        ...(input.published !== undefined ? { published: input.published } : {}),
        ...(input.order !== undefined ? { order: input.order } : {}),
      },
    });

    await this.audit.record({
      actorUserId,
      action: "CAROUSEL_ITEM_UPDATED",
      entity: "CarouselItem",
      entityId: id,
      before: { published: current.published },
      after: { published: updated.published },
      ip,
    });

    return updated;
  }

  async remove(id: string, actorUserId: string, ip: string | null) {
    const db = this.db();
    const current = await db.carouselItem.findUnique({ where: { id } });

    if (!current) throw new NotFoundException("Item não encontrado");

    await db.carouselItem.delete({ where: { id } });

    await this.audit.record({
      actorUserId,
      action: "CAROUSEL_ITEM_DELETED",
      entity: "CarouselItem",
      entityId: id,
      before: { carousel: current.carousel, imageUrl: current.imageUrl },
      ip,
    });

    return { ok: true };
  }
}
