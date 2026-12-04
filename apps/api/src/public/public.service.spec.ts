import { PublicService } from "./public.service";
import type { PrismaService } from "../prisma/prisma.service";

function makePrismaWithoutDatabase() {
  return { db: null } as unknown as PrismaService;
}

describe("PublicService sem banco", () => {
  const service = new PublicService(makePrismaWithoutDatabase());

  it("devolve o conteudo padrao", async () => {
    const content = await service.getContent();

    expect(content["hero.titleLine1"]).toBe("Sua CNH");
    expect(Object.keys(content).length).toBeGreaterThan(5);
  });

  it("nao inventa plano: devolve lista vazia", async () => {
    await expect(service.getPlans()).resolves.toEqual([]);
  });

  it("devolve configuracoes publicas com campos nulos", async () => {
    const settings = await service.getSettings();

    expect(settings["contact.whatsapp"]).toBeNull();
    expect(settings["seo.title"]).toBe("Autoescola Destak");
  });
});
