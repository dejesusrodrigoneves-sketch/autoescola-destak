import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CheckoutService, type CheckoutInput } from "./checkout.service";
import { AsaasClient, AsaasError, type AsaasPayment } from "./asaas.client";
import type { PrismaService } from "../prisma/prisma.service";

const PLAN = {
  id: "plan-1",
  name: "Plano B",
  priceCents: 190000,
  maxInstallments: 12,
  active: true,
};

const KEY_1 = "11111111-1111-4111-8111-111111111111";
const KEY_2 = "22222222-2222-4222-8222-222222222222";

type ChargeRecord = {
  id: string;
  publicToken: string;
  status: string;
  method: "PIX" | "BOLETO" | "CREDIT_CARD";
  amountCents: number;
  installments: number;
  dueDate: Date;
  externalReference: string;
  planId: string;
  description: string;
  buyerName: string;
  buyerCpf: string;
  buyerEmail: string | null;
  buyerPhone: string;
  buyerBirthDate: Date | null;
  buyerAddress: string | null;
  buyerAddressNumber: string | null;
  buyerAddressComplement: string | null;
  buyerProvince: string | null;
  buyerPostalCode: string | null;
  buyerCity: string | null;
  buyerState: string | null;
  consentWhatsapp: boolean | null;
  asaasCustomerId: string | null;
  asaasPaymentId: string | null;
  invoiceUrl: string | null;
  pixPayload: string | null;
  gatewayState: string;
  gatewayError: string | null;
  idempotencyKey: string;
};

type DbMock = {
  plan: { findUnique: jest.Mock };
  charge: {
    findUnique: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
};

type AsaasMock = {
  isConfigured: jest.Mock;
  createCustomer: jest.Mock;
  createPayment: jest.Mock;
  getPixQrCode: jest.Mock;
  findPaymentByExternalReference: jest.Mock;
};

function gatewayPayment(): AsaasPayment {
  return {
    id: "pay-1",
    status: "PENDING",
    value: 1900,
    billingType: "PIX",
    invoiceUrl: "https://asaas.test/invoice/pay-1",
  };
}

function chargeFromInput(input: CheckoutInput): ChargeRecord {
  return {
    id: "charge-1",
    publicToken: "public-token-1",
    status: "PENDING",
    method: input.method,
    amountCents: PLAN.priceCents,
    installments: input.installments ?? 1,
    dueDate: new Date("2026-11-27T12:00:00.000Z"),
    externalReference: "destak-reference-1",
    planId: PLAN.id,
    description: PLAN.name,
    buyerName: input.name,
    buyerCpf: input.cpf,
    buyerEmail: input.email ?? null,
    buyerPhone: input.phone,
    buyerBirthDate: null,
    buyerAddress: input.address?.trim() || null,
    buyerAddressNumber: input.addressNumber?.trim() || null,
    buyerAddressComplement: input.complement?.trim() || null,
    buyerProvince: input.province?.trim() || null,
    buyerPostalCode: input.postalCode?.replace(/\D/g, "") || null,
    buyerCity: input.city?.trim() || null,
    buyerState: input.state?.trim().toUpperCase() || null,
    consentWhatsapp: input.consentWhatsapp,
    asaasCustomerId: null,
    asaasPaymentId: null,
    invoiceUrl: null,
    pixPayload: null,
    gatewayState: "NOT_STARTED",
    gatewayError: null,
    idempotencyKey: input.idempotencyKey,
  };
}

function baseDb(seed: ChargeRecord[] = []) {
  const charges = [...seed];
  const db: DbMock = {
    plan: { findUnique: jest.fn(async () => ({ ...PLAN })) },
    charge: {
      findUnique: jest.fn(async ({ where }: { where: { idempotencyKey?: string } }) =>
        charges.find((charge) => charge.idempotencyKey === where.idempotencyKey) ?? null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const input = data as unknown as CheckoutInput;
        const charge = {
          ...chargeFromInput(input),
          ...data,
          id: `charge-${charges.length + 1}`,
        } as ChargeRecord;
        charges.push(charge);
        return charge;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const charge = charges.find((item) => item.id === where.id);
        if (!charge) throw new Error("charge not found");
        Object.assign(charge, data);
        return charge;
      }),
    },
  };
  return { db, charges };
}

function makeService(db: DbMock) {
  const service = new CheckoutService({ db } as unknown as PrismaService);
  const asaas: AsaasMock = {
    isConfigured: jest.fn(() => true),
    createCustomer: jest.fn(async () => ({ id: "customer-1" })),
    createPayment: jest.fn(async () => gatewayPayment()),
    getPixQrCode: jest.fn(async () => ({ payload: "pix-copy-paste", encodedImage: "image" })),
    findPaymentByExternalReference: jest.fn(async () => null),
  };
  (service as unknown as { asaas: AsaasMock }).asaas = asaas;
  return { service, asaas };
}

function input(overrides: Partial<CheckoutInput> = {}): CheckoutInput {
  return {
    idempotencyKey: KEY_1,
    planId: PLAN.id,
    name: "Aluno Teste",
    cpf: "52998224725",
    phone: "11999999999",
    email: "aluno@example.test",
    method: "PIX",
    birthDate: "1990-04-12",
    address: "Rua das Flores",
    addressNumber: "123",
    complement: "Apto 45",
    province: "Copacabana",
    postalCode: "22010-000",
    city: "Rio de Janeiro",
    state: "RJ",
    installments: 1,
    consentTerms: true,
    consentWhatsapp: true,
    ip: "127.0.0.1",
    ...overrides,
  };
}

describe("CheckoutService — dados obrigatórios e consentimento WhatsApp", () => {
  it("recusa sem aceite de WhatsApp", async () => {
    const { db } = baseDb();
    const { service } = makeService(db);
    await expect(service.create(input({ consentWhatsapp: false }))).rejects.toBeInstanceOf(BadRequestException);
    expect(db.charge.create).not.toHaveBeenCalled();
  });

  it("recusa sem CEP", async () => {
    const { db } = baseDb();
    const { service } = makeService(db);
    await expect(service.create(input({ postalCode: "" }))).rejects.toBeInstanceOf(BadRequestException);
    expect(db.charge.create).not.toHaveBeenCalled();
  });

  it("recusa data de nascimento inválida", async () => {
    const { db } = baseDb();
    const { service } = makeService(db);
    await expect(service.create(input({ birthDate: "12/04/1990" }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it("grava consentimento WhatsApp com timestamp na charge", async () => {
    const { db } = baseDb();
    const { service } = makeService(db);
    await service.create(input());
    const data = db.charge.create.mock.calls[0]?.[0].data as Record<string, unknown>;
    expect(data.consentWhatsapp).toBe(true);
    expect(data.consentWhatsappAt).toBeInstanceOf(Date);
    expect(data.buyerPostalCode).toBe("22010000");
    expect(data.buyerBirthDate).toBeInstanceOf(Date);
  });
});

describe("CheckoutService — idempotência e reconciliação", () => {
  it("duas chamadas idênticas retornam o mesmo token e criam um único pagamento", async () => {
    const { db } = baseDb();
    const { service, asaas } = makeService(db);

    const first = await service.create(input());
    const second = await service.create(input());

    expect(second.publicToken).toBe(first.publicToken);
    expect(asaas.createPayment).toHaveBeenCalledTimes(1);
  });

  it("payload alterado com outra chave cria outra cobrança", async () => {
    const { db, charges } = baseDb();
    const { service, asaas } = makeService(db);

    const first = await service.create(input());
    const second = await service.create(
      input({ idempotencyKey: KEY_2, cpf: "11144477735" }),
    );

    expect(second.publicToken).not.toBe(first.publicToken);
    expect(asaas.createPayment).toHaveBeenCalledTimes(2);
    expect(charges).toHaveLength(2);
  });

  it("persiste os estados CUSTOMER_CREATED, PAYMENT_CREATED e READY", async () => {
    const { db, charges } = baseDb();
    const { service } = makeService(db);

    await service.create(input());

    expect(db.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ gatewayState: "CUSTOMER_CREATED" }) }),
    );
    expect(db.charge.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ gatewayState: "PAYMENT_CREATED" }) }),
    );
    expect(charges[0]?.gatewayState).toBe("READY");
  });

  it("timeout após criar no gateway reconcilia por externalReference e não duplica", async () => {
    const { db, charges } = baseDb();
    const { service, asaas } = makeService(db);
    asaas.createPayment.mockRejectedValue(new AsaasError(502, "timeout", null));
    asaas.findPaymentByExternalReference.mockResolvedValue(gatewayPayment());

    const result = await service.create(input());

    expect(asaas.createPayment).toHaveBeenCalledTimes(1);
    expect(asaas.findPaymentByExternalReference).toHaveBeenCalledWith(
      charges[0]?.externalReference,
    );
    expect(charges[0]?.asaasPaymentId).toBe("pay-1");
    expect(result.invoiceUrl).toBe("https://asaas.test/invoice/pay-1");
  });

  it("P2002 na criação local carrega a cobrança existente em vez de criar outra", async () => {
    const existing = {
      ...chargeFromInput(input()),
      gatewayState: "READY",
      asaasPaymentId: "pay-1",
      asaasCustomerId: "customer-1",
      invoiceUrl: "https://asaas.test/invoice/pay-1",
      pixPayload: "pix-copy-paste",
    };
    const { db } = baseDb([existing]);
    db.charge.findUnique.mockResolvedValueOnce(null);
    db.charge.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("unique", {
        code: "P2002",
        clientVersion: "6.19.3",
      }),
    );
    const { service, asaas } = makeService(db);

    const result = await service.create(input());

    expect(result.publicToken).toBe(existing.publicToken);
    expect(asaas.createPayment).not.toHaveBeenCalled();
  });

  it("CPF sem dígitos verificadores válidos falha antes de gravar ou chamar o gateway", async () => {
    const { db } = baseDb();
    const { service, asaas } = makeService(db);

    await expect(service.create(input({ cpf: "11111111111" }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(db.charge.create).not.toHaveBeenCalled();
    expect(asaas.createCustomer).not.toHaveBeenCalled();
  });
});

describe("AsaasClient.findPaymentByExternalReference", () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.ASAAS_API_KEY;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.ASAAS_API_KEY = originalKey;
  });

  it("consulta payments pelo filtro codificado e devolve o primeiro item", async () => {
    process.env.ASAAS_API_KEY = "test-key";
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ data: [gatewayPayment()] }),
    })) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;

    const result = await new AsaasClient().findPaymentByExternalReference("destak abc");

    expect(result?.id).toBe("pay-1");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/v3/payments?externalReference=destak%20abc"),
      expect.anything(),
    );
  });
});
