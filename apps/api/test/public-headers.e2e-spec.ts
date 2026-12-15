/**
 * Prova de integração da Task 3 (plano 2026-12-14): cada requisição pública
 * gera UMA única escrita na resposta. O defeito nasce da interação entre
 * controller, Nest e Express — por isso o teste é e2e, não unitário.
 * Discriminador: nenhum log com ERR_HTTP_HEADERS_SENT.
 */
import { INestApplication, Logger } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { PublicController } from "../src/public/public.controller";
import { PublicService } from "../src/public/public.service";
import { PrismaService } from "../src/prisma/prisma.service";

const publicServiceStub = {
  getContent: async () => ({ titulo: "Conteúdo" }),
  getPlans: async () => [],
  getSettings: async () => ({}),
};

describe("Rotas públicas — uma única escrita na resposta (e2e)", () => {
  let app: INestApplication;
  let errorSpy: jest.SpyInstance;

  beforeAll(async () => {
    errorSpy = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      controllers: [PublicController],
      providers: [
        { provide: PublicService, useValue: publicServiceStub },
        { provide: PrismaService, useValue: { db: null } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const headerErrors = () =>
    errorSpy.mock.calls.map((call) => String(call[0])).join("\n");

  it("GET sem If-None-Match: 200 com corpo e nenhum ERR_HTTP_HEADERS_SENT", async () => {
    const response = await request(app.getHttpServer()).get("/public/content");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ titulo: "Conteúdo" });
    expect(headerErrors()).not.toContain("ERR_HTTP_HEADERS_SENT");
  });

  it("GET com a ETag atual: 304 sem corpo, headers preservados e nenhum ERR_HTTP_HEADERS_SENT", async () => {
    const first = await request(app.getHttpServer()).get("/public/content");
    const etag = first.headers.etag;
    expect(etag).toBeDefined();

    const second = await request(app.getHttpServer())
      .get("/public/content")
      .set("If-None-Match", etag);

    expect(second.status).toBe(304);
    expect(second.headers["cache-control"]).toBeDefined();
    expect(headerErrors()).not.toContain("ERR_HTTP_HEADERS_SENT");
  });
});
