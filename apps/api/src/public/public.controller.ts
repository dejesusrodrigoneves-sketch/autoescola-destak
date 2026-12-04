import { Controller, Get } from "@nestjs/common";
import { PublicService } from "./public.service";
import { PrismaService } from "../prisma/prisma.service";

@Controller("public")
export class PublicController {
  constructor(
    private readonly publicService: PublicService,
    private readonly prisma: PrismaService,
  ) {}

  @Get("content")
  content() {
    return this.publicService.getContent();
  }

  @Get("plans")
  plans() {
    return this.publicService.getPlans();
  }

  @Get("settings")
  settings() {
    return this.publicService.getSettings();
  }

  /** Itens publicados dos dois carrosseis, na ordem definida pelo admin. */
  @Get("carousels")
  async carousels() {
    const db = this.prisma.db;

    if (!db) {
      return { testimonials: [], photos: [] };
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

    return {
      testimonials: items.filter((i) => i.carousel === "TESTIMONIALS").map(map),
      photos: items.filter((i) => i.carousel === "APPROVED_PHOTOS").map(map),
    };
  }
}
