import { ServiceUnavailableException } from "@nestjs/common";
import { NotificationsService } from "./notifications.service";
import type { PrismaService } from "../prisma/prisma.service";

const NOW = new Date("2026-11-24T12:00:00.000Z");

type QueueItem = {
  id: string;
  destination: string;
  body: string;
  status: string;
  attempts: number;
  nextAttemptAt: Date;
  sendingAt: Date | null;
  createdAt: Date;
};

type DbMock = {
  notificationLog: {
    findMany: jest.Mock;
    updateMany: jest.Mock;
    update: jest.Mock;
  };
};

function queuedItem(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id: "notification-1",
    destination: "5511999999999",
    body: "Pagamento confirmado",
    status: "QUEUED",
    attempts: 0,
    nextAttemptAt: new Date("2026-11-24T11:59:00.000Z"),
    sendingAt: null,
    createdAt: new Date("2026-11-24T11:50:00.000Z"),
    ...overrides,
  };
}

function baseDb(items: QueueItem[]): DbMock {
  return {
    notificationLog: {
      findMany: jest.fn(async () => items),
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(async () => ({})),
    },
  };
}

function makeService(db: DbMock, simulated = false) {
  const service = new NotificationsService({ db } as unknown as PrismaService);
  const sendText = jest.fn(async () => undefined);

  (service as unknown as {
    evolution: { sendText: jest.Mock; isSimulated: () => boolean };
  }).evolution = {
    sendText,
    isSimulated: () => simulated,
  };

  return { service, sendText };
}

const originalEnv = {
  NODE_ENV: process.env.NODE_ENV,
  EVOLUTION_BASE_URL: process.env.EVOLUTION_BASE_URL,
  EVOLUTION_API_KEY: process.env.EVOLUTION_API_KEY,
};

afterEach(() => {
  process.env.NODE_ENV = originalEnv.NODE_ENV;
  if (originalEnv.EVOLUTION_BASE_URL === undefined) delete process.env.EVOLUTION_BASE_URL;
  else process.env.EVOLUTION_BASE_URL = originalEnv.EVOLUTION_BASE_URL;
  if (originalEnv.EVOLUTION_API_KEY === undefined) delete process.env.EVOLUTION_API_KEY;
  else process.env.EVOLUTION_API_KEY = originalEnv.EVOLUTION_API_KEY;
  jest.clearAllMocks();
});

describe("NotificationsService.processPending — aquisição atômica", () => {
  it("dois workers disputam o mesmo item e somente um envia", async () => {
    const db = baseDb([queuedItem()]);
    db.notificationLog.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const first = makeService(db);
    const second = makeService(db);

    const [firstSent, secondSent] = await Promise.all([
      first.service.processPending(NOW),
      second.service.processPending(NOW),
    ]);

    expect(firstSent + secondSent).toBe(1);
    expect(first.sendText.mock.calls.length + second.sendText.mock.calls.length).toBe(1);
    expect(db.notificationLog.updateMany).toHaveBeenCalledTimes(2);
    expect(db.notificationLog.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "notification-1", status: "QUEUED", attempts: 0 }),
        data: expect.objectContaining({ status: "SENDING", sendingAt: NOW }),
      }),
    );
  });

  it("um SENDING fresco não é retomado e o lease usa corte de dois minutos", async () => {
    const db = baseDb([]);

    await expect(makeService(db).service.processPending(NOW)).resolves.toBe(0);

    expect(db.notificationLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            {
              status: "SENDING",
              sendingAt: { lt: new Date("2026-11-24T11:58:00.000Z") },
            },
          ]),
        }),
      }),
    );
    expect(db.notificationLog.updateMany).not.toHaveBeenCalled();
  });

  it("um SENDING abandonado há três minutos volta a ser adquirido e enviado", async () => {
    const stale = queuedItem({
      status: "SENDING",
      attempts: 1,
      sendingAt: new Date("2026-11-24T11:57:00.000Z"),
    });
    const db = baseDb([stale]);
    const { service, sendText } = makeService(db);

    await expect(service.processPending(NOW)).resolves.toBe(1);

    expect(sendText).toHaveBeenCalledTimes(1);
    expect(db.notificationLog.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "notification-1",
          status: "SENDING",
          attempts: 1,
          sendingAt: stale.sendingAt,
        }),
      }),
    );
    expect(db.notificationLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SENT", sendingAt: null }),
      }),
    );
  });

  it("falha no envio limpa o lease e agenda backoff sem marcar SENT", async () => {
    const db = baseDb([queuedItem()]);
    const { service, sendText } = makeService(db);
    sendText.mockRejectedValueOnce(new Error("gateway indisponível"));

    await expect(service.processPending(NOW)).resolves.toBe(0);

    expect(db.notificationLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "QUEUED",
          sendingAt: null,
          nextAttemptAt: new Date("2026-11-24T12:01:00.000Z"),
        }),
      }),
    );
  });

  it("simulação em desenvolvimento é identificada como SIMULATED", async () => {
    process.env.NODE_ENV = "development";
    const db = baseDb([queuedItem()]);
    const { service, sendText } = makeService(db, true);

    await expect(service.processPending(NOW)).resolves.toBe(1);

    expect(sendText).not.toHaveBeenCalled();
    expect(db.notificationLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SENT", error: "SIMULATED" }),
      }),
    );
  });

  it("produção sem Evolution falha antes da aquisição e nunca marca SENT", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.EVOLUTION_BASE_URL;
    delete process.env.EVOLUTION_API_KEY;
    const db = baseDb([queuedItem()]);
    const { service } = makeService(db, true);

    await expect(service.processPending(NOW)).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(db.notificationLog.updateMany).not.toHaveBeenCalled();
    expect(db.notificationLog.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "SENT" }) }),
    );
  });
});
