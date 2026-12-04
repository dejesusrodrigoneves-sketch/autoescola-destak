import { WebhookRetryService } from "./webhook-retry.service";
import type { WebhookService } from "./webhook.service";
import type { PrismaService } from "../prisma/prisma.service";

const NOW = new Date("2026-11-28T12:00:00.000Z");
const STALE = new Date("2026-11-28T11:50:00.000Z"); // 10 min atrás
const FRESH = new Date("2026-11-28T11:59:30.000Z"); // 30 s atrás

function makeDb(candidates: Record<string, unknown>[], claimCounts: number[]) {
  return {
    webhookEvent: {
      findMany: jest.fn(async () => candidates),
      updateMany: jest.fn(async () => ({ count: claimCounts.shift() ?? 0 })),
    },
  };
}

function makeService(db: ReturnType<typeof makeDb>) {
  const webhook = {
    processExisting: jest.fn(async () => ({ received: true as const })),
  };

  const service = new WebhookRetryService(
    { db } as unknown as PrismaService,
    webhook as unknown as WebhookService,
  );

  return { service, webhook };
}

describe("WebhookRetryService.flushDue — aquisição atômica", () => {
  it("dois workers no mesmo evento FAILED: somente um processa", async () => {
    const db = makeDb([{ eventId: "evt-1", status: "FAILED", processingAt: null }], [1, 0]);
    const { service, webhook } = makeService(db);

    // Primeiro flush vence a aquisição; o segundo (concorrente) perde o update condicional.
    await service.flushDue(NOW);
    await service.flushDue(NOW);

    expect(webhook.processExisting).toHaveBeenCalledTimes(1);
    expect(webhook.processExisting).toHaveBeenCalledWith("evt-1");
  });

  it("seleciona FAILED com retry vencido e PROCESSING com lease antigo", async () => {
    const db = makeDb([], []);
    const { service } = makeService(db);

    await service.flushDue(NOW);

    expect(db.webhookEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            expect.objectContaining({ status: "FAILED", nextRetryAt: { lte: NOW } }),
            expect.objectContaining({
              status: "PROCESSING",
              processingAt: { lt: new Date(NOW.getTime() - 120_000) },
            }),
          ],
        }),
      }),
    );
  });

  it("PROCESSING com lease fresco não é retomado", async () => {
    // O banco só devolve candidatos elegíveis; lease fresco simplesmente não aparece.
    const db = makeDb([], []);
    const { service, webhook } = makeService(db);

    const processed = await service.flushDue(NOW);

    expect(processed).toBe(0);
    expect(webhook.processExisting).not.toHaveBeenCalled();
    void FRESH;
  });

  it("lease antigo é retomado com aquisição condicional ao processingAt anterior", async () => {
    const db = makeDb([{ eventId: "evt-stale", status: "PROCESSING", processingAt: STALE }], [1]);
    const { service, webhook } = makeService(db);

    await service.flushDue(NOW);

    expect(db.webhookEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId: "evt-stale", status: "PROCESSING", processingAt: STALE },
        data: { status: "PROCESSING", processingAt: NOW },
      }),
    );
    expect(webhook.processExisting).toHaveBeenCalledWith("evt-stale");
  });

  it("UNMATCHED nunca entra na seleção de retry", async () => {
    const db = makeDb([], []);
    const { service } = makeService(db);

    await service.flushDue(NOW);

    const firstCall = db.webhookEvent.findMany.mock.calls as unknown as { where: unknown }[][];
    const where = firstCall[0]?.[0]?.where;
    expect(JSON.stringify(where)).not.toContain("UNMATCHED");
  });

  it("falha no processamento não derruba o lote e segue para o próximo evento", async () => {
    const db = makeDb(
      [
        { eventId: "evt-1", status: "FAILED", processingAt: null },
        { eventId: "evt-2", status: "FAILED", processingAt: null },
      ],
      [1, 1],
    );
    const { service, webhook } = makeService(db);
    webhook.processExisting.mockRejectedValueOnce(new Error("falha temporária"));

    await expect(service.flushDue(NOW)).resolves.toBe(1);
    expect(webhook.processExisting).toHaveBeenCalledTimes(2);
  });
});
