import { Prisma } from "@prisma/client";
import { NotificationsService } from "./notifications.service";
import type { PrismaService } from "../prisma/prisma.service";

const charge = {
  id: "charge-1",
  buyerName: "Aluno Teste",
  amountCents: 190000,
  method: "PIX",
  externalReference: "destak-abc",
  description: "Plano B",
};

describe("NotificationsService.enqueuePaymentConfirmed — deduplicação", () => {
  it("dois eventos PAID diferentes usam a mesma chave e uma segunda inserção duplicada é ignorada", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError("unique", {
      code: "P2002",
      clientVersion: "6.19.3",
    });
    const create = jest
      .fn()
      .mockResolvedValueOnce({ id: "notification-1" })
      .mockRejectedValueOnce(duplicate);
    const db = {
      siteSetting: {
        findUnique: jest.fn(async ({ where }: { where: { key: string } }) => ({
          value: where.key === "school.whatsapp" ? "5511999999999" : "{{nome}}: {{valor}}",
        })),
      },
      notificationLog: { create },
    };
    const service = new NotificationsService({ db } as unknown as PrismaService);

    await service.enqueuePaymentConfirmed(charge);
    await expect(service.enqueuePaymentConfirmed(charge)).resolves.toBeUndefined();

    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]?.[0]?.data.dedupeKey).toBe("payment-confirmed:charge-1");
    expect(create.mock.calls[1]?.[0]?.data.dedupeKey).toBe("payment-confirmed:charge-1");
  });
});
