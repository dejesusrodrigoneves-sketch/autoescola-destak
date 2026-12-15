/**
 * Pins do cache com ETag do PublicController + contrato de etagMatches
 * (plano 2026-12-14 — Task 3). A prova da dupla resposta é o e2e
 * (test/public-headers.e2e-spec.ts); aqui travamos o comportamento do helper.
 */
import { createHash } from "node:crypto";
import { PublicController, etagMatches } from "./public.controller";
import type { Response } from "express";

const CONTENT = { titulo: "Conteúdo" };

function etagOf(payload: unknown): string {
  return `W/"${createHash("sha1").update(JSON.stringify(payload)).digest("hex").slice(0, 20)}"`;
}

function makeRes(reqHeaders: Record<string, string> = {}) {
  const res = {
    req: { headers: reqHeaders },
    setHeader: jest.fn(),
    send: jest.fn(),
    status: jest.fn().mockReturnThis(),
    end: jest.fn(),
  };
  return res as unknown as Response;
}

function makeController(): PublicController {
  const publicService = {
    getContent: async () => CONTENT,
    getPlans: async () => [],
    getSettings: async () => ({}),
  };
  return new PublicController(publicService as never, { db: null } as never);
}

describe("PublicController — cache com ETag (pins)", () => {
  it("sem If-None-Match: envia JSON uma única vez e nunca responde 304", async () => {
    const res = makeRes();
    await makeController().content(res);

    expect(res.send).toHaveBeenCalledTimes(1);
    expect(res.send).toHaveBeenCalledWith(JSON.stringify(CONTENT));
    expect(res.status).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", expect.stringContaining("max-age=30"));
    expect(res.setHeader).toHaveBeenCalledWith("ETag", etagOf(CONTENT));
    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "application/json; charset=utf-8");
  });

  it("If-None-Match igual à ETag: 304 vazio com headers preservados e sem send", async () => {
    const res = makeRes({ "if-none-match": etagOf(CONTENT) });
    await makeController().content(res);

    expect(res.status).toHaveBeenCalledWith(304);
    expect(res.end).toHaveBeenCalledTimes(1);
    expect(res.send).not.toHaveBeenCalled();
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", expect.stringContaining("max-age=30"));
    expect(res.setHeader).toHaveBeenCalledWith("ETag", etagOf(CONTENT));
  });
});

describe("etagMatches — formatos de If-None-Match", () => {
  const etag = `W/"abc123"`;

  it("casamento exato e formato forte recebido (comparação fraca)", () => {
    expect(etagMatches(etag, etag)).toBe(true);
    expect(etagMatches(`"abc123"`, etag)).toBe(true);
  });

  it("lista de ETags e asterisco", () => {
    expect(etagMatches(`W/"outro", ${etag}`, etag)).toBe(true);
    expect(etagMatches("*", etag)).toBe(true);
  });

  it("não casa quando nenhuma combina; header ausente é falso", () => {
    expect(etagMatches(`W/"outro"`, etag)).toBe(false);
    expect(etagMatches(undefined, etag)).toBe(false);
  });
});
