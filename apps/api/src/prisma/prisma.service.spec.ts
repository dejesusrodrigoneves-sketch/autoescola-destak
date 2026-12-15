/**
 * Sondagem tipada de schema (plano 2026-12-14 — Task 4).
 *
 * Canário `charge.findFirst({ select: { consentWhatsapp: true } })`: chamada
 * TIPADA valida as colunas da migration mais recente E os metadados do client
 * gerado — um Prisma Client velho lança PrismaClientValidationError mesmo com
 * o banco atualizado, coisa que a sondagem antiga ($queryRaw SELECT 1) não
 * detecta. Cache de 30s para o health não consultar a cada probe.
 */
import { Prisma } from "@prisma/client";
import { PrismaService } from "./prisma.service";

type ClientMock = {
  charge: { findFirst: jest.Mock };
  $queryRaw: jest.Mock;
};

function makeService(client: Partial<ClientMock>): { service: PrismaService; client: ClientMock } {
  const full: ClientMock = {
    charge: { findFirst: jest.fn() },
    $queryRaw: jest.fn(async () => []),
    ...client,
  };
  const service = new PrismaService();
  (service as unknown as { client: PrismaClient | null }).client = full as unknown as PrismaClient;
  return { service, client: full };
}

describe("PrismaService.schemaReady — canário tipado com cache", () => {
  afterEach(() => jest.restoreAllMocks());

  it("client velho (banco atualizado): $queryRaw passa mas a chamada tipada falha → false", async () => {
    const { service } = makeService({
      charge: {
        findFirst: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientValidationError(
            "Unknown argument `consentWhatsapp`",
            { clientVersion: "6.19.3" },
          ),
        ),
      },
    });

    await expect(service.schemaReady()).resolves.toBe(false);
  });

  it("sondagem tipada passa → true", async () => {
    const { service } = makeService({ charge: { findFirst: jest.fn(async () => null) } });

    await expect(service.schemaReady()).resolves.toBe(true);
  });

  it("sem client conectado → false", async () => {
    const service = new PrismaService();
    (service as unknown as { client: PrismaClient | null }).client = null;

    await expect(service.schemaReady()).resolves.toBe(false);
  });

  it("consulta uma vez dentro do TTL e de novo depois de expirar", async () => {
    let now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    const { service, client } = makeService({ charge: { findFirst: jest.fn(async () => null) } });

    await service.schemaReady();
    await service.schemaReady();
    expect(client.charge.findFirst).toHaveBeenCalledTimes(1);

    now += 31_000;
    await service.schemaReady();
    expect(client.charge.findFirst).toHaveBeenCalledTimes(2);
  });
});
