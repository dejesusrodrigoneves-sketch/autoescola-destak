import { Prisma } from "@prisma/client";
import { PaymentProvisioningService } from "./payment-provisioning.service";

const charge = {
  id: "charge-1",
  kind: "PLAN",
  studentId: null,
  buyerName: "Aluno Teste",
  buyerCpf: "12345678901",
  buyerEmail: "aluno@teste.com",
  buyerPhone: "21999998888",
  buyerBirthDate: "1990-04-12",
  buyerAddress: "Rua das Flores",
  buyerAddressNumber: "123",
  buyerAddressComplement: "Apto 45",
  buyerProvince: "Copacabana",
  buyerPostalCode: "22010-000",
  buyerCity: "Rio de Janeiro",
  buyerState: "RJ",
  consentWhatsapp: true,
};

function makeTx(overrides: Partial<Record<string, jest.Mock>> = {}) {
  return {
    student: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async () => ({ id: "student-1", userId: "user-1", phone: "21999998888", consentWhatsapp: true })),
      ...overrides.student,
    },
    user: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async () => ({ id: "user-1" })),
      ...overrides.user,
    },
    charge: { update: jest.fn(async () => ({})) },
    passwordResetToken: { create: jest.fn(async () => ({})) },
  } as never;
}

describe("PaymentProvisioningService.ensureChargeStudent", () => {
  const service = new PaymentProvisioningService();

  it("charge de plano sem studentId: cria User PENDING + Student com endereço e consentimento, e vincula a charge", async () => {
    const tx = makeTx();

    const result = await service.ensureChargeStudent(tx, charge);

    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          role: "STUDENT",
          status: "PENDING",
          passwordHash: "pending-first-access",
          mustChangePassword: true,
          email: "aluno@teste.com",
        }),
      }),
    );
    expect(tx.student.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cpf: "12345678901",
          phone: "21999998888",
          address: "Rua das Flores",
          addressNumber: "123",
          province: "Copacabana",
          postalCode: "22010000",
          city: "Rio de Janeiro",
          state: "RJ",
          consentWhatsapp: true,
          consentWhatsappAt: expect.any(Date),
        }),
      }),
    );
    expect(tx.charge.update).toHaveBeenCalledWith({
      where: { id: "charge-1" },
      data: { studentId: "student-1" },
    });
    expect(result).toEqual({ id: "student-1", userId: "user-1", phone: "21999998888", consentWhatsapp: true });
  });

  it("CPF já cadastrado: vincula sem criar nada (telefone do cadastro vence)", async () => {
    const tx = makeTx({
      student: {
        findUnique: jest.fn(async () => ({ id: "student-existing", userId: "user-existing", phone: "21988887777", consentWhatsapp: false })),
        create: jest.fn(),
      },
    });

    const result = await service.ensureChargeStudent(tx, charge);

    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.student.create).not.toHaveBeenCalled();
    expect(tx.charge.update).toHaveBeenCalledWith({ where: { id: "charge-1" }, data: { studentId: "student-existing" } });
    expect(result?.id).toBe("student-existing");
    expect(result?.consentWhatsapp).toBe(false);
  });

  it("charge com studentId fantasma: reprovisiona por CPF em vez de confiar no vínculo", async () => {
    const tx = makeTx();
    const result = await service.ensureChargeStudent(tx, { ...charge, studentId: "student-x" });

    // student-x não existe (findUnique devolve null): o serviço avisa e reprovisiona por CPF.
    expect(tx.user.create).toHaveBeenCalledTimes(1);
    expect(tx.charge.update).toHaveBeenCalledWith({
      where: { id: "charge-1" },
      data: { studentId: "student-1" },
    });
    expect(result?.id).toBe("student-1");
  });

  it("P2002 na corrida (webhook × markPaid): relê pelo CPF e vincula o vencedor", async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "6.19.3" });
    const tx = makeTx({
      student: {
        // 1ª chamada (busca prévia): null; 2ª (relê após P2002): vencedor
        findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
          id: "student-winner",
          userId: "user-winner",
          phone: "21977776666",
          consentWhatsapp: true,
        }),
        create: jest.fn(async () => {
          throw p2002;
        }),
      },
    });

    const result = await service.ensureChargeStudent(tx, charge);

    expect(result?.id).toBe("student-winner");
    expect(tx.charge.update).toHaveBeenCalledWith({ where: { id: "charge-1" }, data: { studentId: "student-winner" } });
  });

  it("email já usado por outro usuário: cria com placeholder derivado do CPF e loga", async () => {
    const tx = makeTx({
      user: {
        findUnique: jest.fn(async () => ({ id: "other-user" })),
        create: jest.fn(async () => ({ id: "user-1" })),
      },
    });

    await service.ensureChargeStudent(tx, charge);

    expect(tx.user.create.mock.calls[0]?.[0].data.email).toBe("cpf-12345678901@sem-email.destak.local");
  });

  it("charge EXTRA sem studentId: retorna null sem escrever nada", async () => {
    const tx = makeTx();
    const result = await service.ensureChargeStudent(tx, { ...charge, kind: "EXTRA" });
    expect(result).toBeNull();
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.charge.update).not.toHaveBeenCalled();
  });
});

describe("PaymentProvisioningService.issueFirstAccessToken", () => {
  it("cria token FIRST_ACCESS com validade de 24h e retorna a URL completa", async () => {
    const tx = makeTx();
    const before = Date.now();

    const url = await new PaymentProvisioningService().issueFirstAccessToken(tx, "user-1");

    expect(url).toMatch(/^http:\/\/localhost:5173\/primeiro-acesso\?token=[0-9a-f]{64}$/);
    const data = tx.passwordResetToken.create.mock.calls[0]?.[0].data;
    expect(data.userId).toBe("user-1");
    expect(data.purpose).toBe("FIRST_ACCESS");
    expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    // nunca persiste o token claro
    expect(JSON.stringify(data)).not.toContain(url.split("token=")[1]);
    const expiresMs = data.expiresAt.getTime();
    expect(expiresMs).toBeGreaterThanOrEqual(before + 24 * 60 * 60 * 1000);
    expect(expiresMs).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60 * 1000 + 5000);
  });
});
