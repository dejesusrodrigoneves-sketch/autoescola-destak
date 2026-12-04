import { ConflictException } from "@nestjs/common";
import { WhatsappController } from "./whatsapp.controller";
import { EvolutionClient } from "./evolution.client";
import type { NotificationsService } from "./notifications.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuditService } from "../admin/audit.service";

function makeController(evolution: Partial<EvolutionClient>) {
  const notifications = { useInstance: jest.fn() } as unknown as NotificationsService;
  const prisma = { db: null } as unknown as PrismaService;
  const audit = { record: jest.fn(async () => undefined) } as unknown as AuditService;

  const controller = new WhatsappController(notifications, prisma, audit);
  // injeta o client mockado
  (controller as unknown as { evolution: EvolutionClient }).evolution =
    evolution as EvolutionClient;

  return { controller, audit };
}

const req = { ip: "127.0.0.1" } as unknown as import("express").Request;

describe("WhatsappController — instancia unica e so ADMIN", () => {
  it("recusa criar quando a instancia ja existe (409)", async () => {
    const { controller } = makeController({
      isConfigured: () => true,
      instanceExists: async () => true,
      createInstance: jest.fn(),
    });

    await expect(
      controller.createInstance({ instanceName: "costasalgados-testedev" }, req),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("cria quando nao existe e normaliza o numero", async () => {
    const createInstance = jest.fn(async () => undefined);
    const { controller, audit } = makeController({
      isConfigured: () => true,
      instanceExists: async () => false,
      createInstance,
      setInstanceName: jest.fn(),
    });

    const result = await controller.createInstance(
      { instanceName: "destak", number: "(11) 91234-5678" },
      req,
    );

    expect(result).toEqual({ ok: true, instanceName: "destak" });
    expect(createInstance).toHaveBeenCalledWith("destak", "5511912345678");
    expect(audit.record).toHaveBeenCalled();
  });

  it("rejeita numero invalido com 400", async () => {
    const { controller } = makeController({
      isConfigured: () => true,
      instanceExists: async () => false,
      createInstance: jest.fn(),
    });

    await expect(
      controller.createInstance({ instanceName: "destak", number: "123" }, req),
    ).rejects.toThrow("Número inválido");
  });
});
