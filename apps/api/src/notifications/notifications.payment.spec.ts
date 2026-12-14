import { Prisma } from "@prisma/client";
import { NotificationsService } from "./notifications.service";
import type { PrismaService } from "../prisma/prisma.service";

const charge = {
  id: "charge-1",
  buyerName: "Aluno Teste",
  buyerPhone: "5521999998888",
  amountCents: 190000,
  method: "PIX",
  externalReference: "destak-abc",
  description: "Plano B",
};

const ACCESS_URL = "https://app.destak.local/primeiro-acesso?token=tok-1";

function makeDb(create: jest.Mock) {
  return {
    siteSetting: {
      findUnique: jest.fn(async ({ where }: { where: { key: string } }) => ({
        value: where.key === "school.whatsapp" ? "5511999999999" : undefined,
      })),
    },
    notificationLog: { create },
  };
}

function makeService(db: unknown) {
  return new NotificationsService({ db } as unknown as PrismaService);
}

describe("NotificationsService.enqueuePaymentConfirmed — escola + aluno", () => {
  it("com consentimento e link: enfileira duas mensagens com dedupeKeys distintas", async () => {
    const create = jest.fn().mockResolvedValue({ id: "n" });
    const service = makeService(makeDb(create));

    await service.enqueuePaymentConfirmed(charge, undefined, {
      accessUrl: ACCESS_URL,
      student: { phone: "5521999998888", consentWhatsapp: true },
    });

    expect(create).toHaveBeenCalledTimes(2);
    const [schoolCall, alunoCall] = create.mock.calls.map((c) => c[0].data);
    expect(schoolCall.dedupeKey).toBe("payment-confirmed:charge-1:school");
    expect(schoolCall.destination).toBe("5511999999999");
    expect(alunoCall.dedupeKey).toBe("payment-confirmed:charge-1:aluno");
    expect(alunoCall.destination).toBe("5521999998888");
    expect(alunoCall.body).toContain(ACCESS_URL);
    expect(alunoCall.body).toContain("24 horas");
  });

  it("sem consentimento do aluno: enfileira só a escola", async () => {
    const create = jest.fn().mockResolvedValue({ id: "n" });
    const service = makeService(makeDb(create));

    await service.enqueuePaymentConfirmed(charge, undefined, {
      accessUrl: ACCESS_URL,
      student: { phone: "5521999998888", consentWhatsapp: false },
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]?.data.dedupeKey).toBe("payment-confirmed:charge-1:school");
  });

  it("sem options.student: só a escola (compatibilidade com chamada antiga)", async () => {
    const create = jest.fn().mockResolvedValue({ id: "n" });
    const service = makeService(makeDb(create));

    await service.enqueuePaymentConfirmed(charge);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]?.data.dedupeKey).toBe("payment-confirmed:charge-1:school");
  });

  it("telefone do aluno inválido: pula a mensagem do aluno", async () => {
    const create = jest.fn().mockResolvedValue({ id: "n" });
    const service = makeService(makeDb(create));

    await service.enqueuePaymentConfirmed(charge, undefined, {
      student: { phone: "123", consentWhatsapp: true },
    });

    expect(create).toHaveBeenCalledTimes(1);
  });

  it("segunda chamada com mesma charge: duplicatas ignoradas por dedupeKey (P2002)", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError("unique", {
      code: "P2002",
      clientVersion: "6.19.3",
    });
    const create = jest
      .fn()
      .mockResolvedValueOnce({ id: "notification-1" })
      .mockRejectedValueOnce(duplicate)
      .mockResolvedValueOnce({ id: "notification-2" })
      .mockRejectedValueOnce(duplicate);
    const service = makeService(makeDb(create));

    await service.enqueuePaymentConfirmed(charge, undefined, {
      accessUrl: ACCESS_URL,
      student: { phone: "5521999998888", consentWhatsapp: true },
    });
    await expect(
      service.enqueuePaymentConfirmed(charge, undefined, {
        accessUrl: ACCESS_URL,
        student: { phone: "5521999998888", consentWhatsapp: true },
      }),
    ).resolves.toBeUndefined();

    expect(create).toHaveBeenCalledTimes(4);
    // Cada chamada enfileira escola e depois aluno; a 2ª chamada inteira cai em P2002.
    expect(create.mock.calls.map((c) => c[0]?.data.dedupeKey)).toEqual([
      "payment-confirmed:charge-1:school",
      "payment-confirmed:charge-1:aluno",
      "payment-confirmed:charge-1:school",
      "payment-confirmed:charge-1:aluno",
    ]);
  });
});
