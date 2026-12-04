import { ValidationPipe, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";

describe("API publica (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1", { exclude: ["health"] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("devolve o conteudo padrao em /api/v1/public/content", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/public/content")
      .expect(200);

    expect(response.body["hero.titleLine1"]).toBe("Sua CNH");
  });

  it("devolve somente planos publicos no contrato esperado", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/public/plans")
      .expect(200);

    // Banco de desenvolvimento pode ter dados reais: o contrato e a forma da
    // resposta, nao o estado global do banco.
    expect(Array.isArray(response.body)).toBe(true);
    for (const plan of response.body as Record<string, unknown>[]) {
      expect(plan).toHaveProperty("id");
      expect(plan).toHaveProperty("name");
      expect(plan).toHaveProperty("priceCents");
    }
  });

  it("devolve apenas configuracoes publicas", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/public/settings")
      .expect(200);

    // Chave com ponto literal: acesso por colchetes, nao toHaveProperty aninhado.
    expect(response.body["contact.whatsapp"]).toBeDefined();
    expect(response.body).not.toHaveProperty("school.whatsappTemplate");
  });
});
