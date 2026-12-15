import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import { createHash } from "node:crypto";
import { PublicService } from "./public.service";
import { PrismaService } from "../prisma/prisma.service";

/**
 * Cache compartilhado dos endpoints publicos: o conteudo muda pouco e o banco
 * fica em regiao distante (RTT alto). 30s de frescor + 5min de stale-while-
 * revalidate no CDN/navegador; ETag fraca devolve 304 barato na revalidacao.
 */
const PUBLIC_CACHE = "public, max-age=30, stale-while-revalidate=300";

/**
 * Comparação fraca de If-None-Match (RFC 7232): casa a ETag exata, o formato
 * forte recebido (sem W/), listas separadas por vírgula e '*'.
 */
export function etagMatches(header: string | string[] | undefined, etag: string): boolean {
  const value = Array.isArray(header) ? header.join(",") : header;
  if (!value) return false;
  const weak = (candidate: string) => candidate.trim().replace(/^W\//, "");
  return value.split(",").some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === "*" || weak(trimmed) === weak(etag);
  });
}

/** Envia JSON com ETag: cliente com a mesma assinatura recebe 304 vazio. */
function sendWithEtag(res: Response, payload: unknown): void {
  const body = JSON.stringify(payload);
  const etag = `W/"${createHash("sha1").update(body).digest("hex").slice(0, 20)}"`;

  res.setHeader("Cache-Control", PUBLIC_CACHE);
  res.setHeader("ETag", etag);

  if (etagMatches(res.req?.headers["if-none-match"], etag)) {
    res.status(304).end();
    return;
  }

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.send(body);
}

@Controller("public")
export class PublicController {
  constructor(
    private readonly publicService: PublicService,
    private readonly prisma: PrismaService,
  ) {}

  @Get("content")
  async content(@Res() res: Response) {
    sendWithEtag(res, await this.publicService.getContent());
  }

  @Get("plans")
  async plans(@Res() res: Response) {
    sendWithEtag(res, await this.publicService.getPlans());
  }

  @Get("settings")
  async settings(@Res() res: Response) {
    sendWithEtag(res, await this.publicService.getSettings());
  }

  /** Itens publicados dos dois carrosseis, na ordem definida pelo admin. */
  @Get("carousels")
  async carousels(@Res() res: Response) {
    const db = this.prisma.db;

    if (!db) {
      sendWithEtag(res, { testimonials: [], photos: [] });
      return;
    }

    const items = await db.carouselItem.findMany({
      where: { published: true },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      select: {
        id: true,
        carousel: true,
        mediaType: true,
        studentName: true,
        category: true,
        text: true,
        imageUrl: true,
        imageAlt: true,
      },
    });

    const map = (item: (typeof items)[number]) => ({
      id: item.id,
      author: item.studentName ?? "Aluno Destak",
      category: item.category ?? "",
      quote: item.text ?? "",
      media: item.mediaType === "VIDEO" ? ("video" as const) : ("photo" as const),
      imageUrl: item.imageUrl ?? "",
      imageAlt: item.imageAlt ?? "",
    });

    sendWithEtag(res, {
      testimonials: items.filter((i) => i.carousel === "TESTIMONIALS").map(map),
      photos: items.filter((i) => i.carousel === "APPROVED_PHOTOS").map(map),
    });
  }
}
