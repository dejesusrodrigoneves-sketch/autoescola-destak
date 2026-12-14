import { AdminStudentsService } from "./students.service";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuditService } from "../audit.service";

const audit = { record: jest.fn(async () => undefined) } as unknown as AuditService;

describe("AdminStudentsService.create — consentimento LGPD e endereço", () => {
  it("grava consentWhatsapp com timestamp e endereço completo quando informados", async () => {
    const studentCreate = jest.fn(async () => ({ id: "s1" }));
    const userCreate = jest.fn(async () => ({ id: "u1" }));
    const tx = {
      user: { create: userCreate, findUnique: jest.fn(async () => null) },
      student: { create: studentCreate, findUnique: jest.fn(async () => null) },
      plan: { findUnique: jest.fn(async () => null) },
      enrollment: { create: jest.fn() },
    };
    const db = {
      user: { findUnique: jest.fn(async () => null) },
      student: { findUnique: jest.fn(async () => null) },
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    };
    const service = new AdminStudentsService({ db } as unknown as PrismaService, audit);

    await service.create(
      {
        name: "Aluno Teste",
        email: "a@b.test",
        cpf: "12345678901",
        phone: "21999998888",
        consentWhatsapp: true,
        address: "Rua das Flores",
        addressNumber: "123",
        province: "Copacabana",
        postalCode: "22010-000",
        city: "Rio de Janeiro",
        state: "rj",
      },
      "admin-1",
      null,
    );

    expect(studentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          consentWhatsapp: true,
          consentWhatsappAt: expect.any(Date),
          address: "Rua das Flores",
          addressNumber: "123",
          province: "Copacabana",
          postalCode: "22010000",
          city: "Rio de Janeiro",
          state: "RJ",
        }),
      }),
    );
  });

  it("sem consentimento: grava false e sem timestamp", async () => {
    const studentCreate = jest.fn(async () => ({ id: "s1" }));
    const tx = {
      user: { create: jest.fn(async () => ({ id: "u1" })), findUnique: jest.fn(async () => null) },
      student: { create: studentCreate, findUnique: jest.fn(async () => null) },
      plan: { findUnique: jest.fn(async () => null) },
      enrollment: { create: jest.fn() },
    };
    const db = {
      user: { findUnique: jest.fn(async () => null) },
      student: { findUnique: jest.fn(async () => null) },
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    };
    const service = new AdminStudentsService({ db } as unknown as PrismaService, audit);

    await service.create(
      { name: "Aluno", email: "a@b.test", cpf: "12345678901", phone: "21999998888" },
      "admin-1",
      null,
    );

    expect(studentCreate.mock.calls[0]?.[0].data.consentWhatsapp).toBe(false);
    expect(studentCreate.mock.calls[0]?.[0].data.consentWhatsappAt).toBeNull();
  });
});
