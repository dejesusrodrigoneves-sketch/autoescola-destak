/**
 * Contrato corrigido de falhas do gateway no checkout (plano
 * docs/superpowers/plans/2026-12-14-checkout-gateway-500.md — Task 1).
 *
 * 14 casos: mapeamento de erros (503 amigável / 400 acionável), mínimo de
 * R$ 5,00, callback governado por ASAAS_CALLBACK_DOMAIN e retry restrito ao
 * erro de domínio/callback. A fila de fetch captura método/URL/corpo de cada
 * chamada — nada de mocks por contagem implícita. Os mocks provam o contrato
 * INTERNO; a prova do comportamento real do Asaas é a verificação em sandbox
 * (Task 0, passo 1 / Task 6, passo 4).
 */
import { HttpException, Logger } from "@nestjs/common";
import { CheckoutService, type CheckoutInput } from "./checkout.service";
import type { PrismaService } from "../prisma/prisma.service";

const PLAN = {
  id: "plan-1",
  name: "Plano B",
  priceCents: 190000,
  maxInstallments: 12,
  active: true,
};

const DOMAIN_ERROR_BODY = {
  errors: [{
    code: "invalid_action",
    description:
      "Não há nenhum domínio configurado em sua conta. Cadastre um site em Minha Conta na aba Informações.",
  }],
};

function input(overrides: Partial<CheckoutInput> = {}): CheckoutInput {
  return {
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
    planId: PLAN.id,
    name: "Aluno Teste",
    cpf: "52998224725",
    phone: "21999998888",
    email: "aluno@teste.com",
    method: "BOLETO",
    birthDate: "1990-04-12",
    address: "Rua das Flores",
    addressNumber: "123",
    complement: "Apto 45",
    province: "Copacabana",
    postalCode: "22010-000",
    city: "Rio de Janeiro",
    state: "RJ",
    installments: undefined,
    consentTerms: true,
    consentWhatsapp: true,
    ip: "127.0.0.1",
    ...overrides,
  };
}

type ChargeRecord = {
  id: string;
  gatewayState: string;
  gatewayError: string | null;
  asaasCustomerId: string | null;
  asaasPaymentId: string | null;
  method: "BOLETO" | "PIX" | "CREDIT_CARD";
  amountCents: number;
  installments: number;
  dueDate: Date | null;
  externalReference: string;
  planId: string;
  description: string;
  publicToken: string;
  // Campos comparados por sameCheckout(): a cobrança semeada precisa bater
  // exatamente com o input() para não cair no Conflict de idempotência.
  buyerName: string;
  buyerCpf: string;
  buyerEmail: string | null;
  buyerPhone: string;
  buyerAddress: string | null;
  buyerAddressNumber: string | null;
  buyerAddressComplement: string | null;
  buyerProvince: string | null;
  buyerPostalCode: string | null;
  buyerCity: string | null;
  buyerState: string | null;
  consentWhatsapp: boolean | null;
};

function makeCharge(overrides: Partial<ChargeRecord> = {}): ChargeRecord {
  return {
    id: "charge-1",
    gatewayState: "NOT_STARTED",
    gatewayError: null,
    asaasCustomerId: null,
    asaasPaymentId: null,
    method: "BOLETO",
    amountCents: PLAN.priceCents,
    installments: 1,
    dueDate: new Date("2026-12-17T12:00:00.000Z"),
    externalReference: "destak-ref-1",
    planId: PLAN.id,
    description: PLAN.name,
    publicToken: "public-token-1",
    buyerName: "Aluno Teste",
    buyerCpf: "52998224725",
    buyerEmail: "aluno@teste.com",
    buyerPhone: "21999998888",
    buyerAddress: "Rua das Flores",
    buyerAddressNumber: "123",
    buyerAddressComplement: "Apto 45",
    buyerProvince: "Copacabana",
    buyerPostalCode: "22010000",
    buyerCity: "Rio de Janeiro",
    buyerState: "RJ",
    consentWhatsapp: true,
    ...overrides,
  };
}

type FetchStep = { status: number; body?: unknown } | { networkError: true };
type FetchCall = { method: string; url: string; bodyJson?: Record<string, unknown> };

/** Fila de respostas/erros: captura método, URL e corpo de cada chamada. */
function useFetchQueue(steps: FetchStep[]): FetchCall[] {
  const calls: FetchCall[] = [];
  global.fetch = jest.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const bodyJson = init?.body
      ? (JSON.parse(String(init.body)) as Record<string, unknown>)
      : undefined;
    calls.push({ method: (init?.method ?? "GET").toUpperCase(), url, bodyJson });
    const step = steps.shift();
    if (!step) throw new TypeError("fila de fetch vazia");
    if ("networkError" in step) throw new TypeError("fetch failed");
    return {
      ok: step.status >= 200 && step.status < 300,
      status: step.status,
      json: async () => step.body ?? {},
    };
  }) as unknown as typeof fetch;
  return calls;
}

const paymentPosts = (calls: FetchCall[]) =>
  calls.filter((c) => c.method === "POST" && c.url.endsWith("/v3/payments"));
const customerPosts = (calls: FetchCall[]) =>
  calls.filter((c) => c.method === "POST" && c.url.endsWith("/v3/customers"));

function makeDb(
  opts: {
    seed?: ChargeRecord | null;
    created?: Partial<ChargeRecord>;
    plan?: Partial<typeof PLAN>;
  } = {},
) {
  const plan = { ...PLAN, ...opts.plan };
  let stored: ChargeRecord | null = opts.seed ?? null;
  const db = {
    plan: { findUnique: jest.fn(async () => ({ ...plan })) },
    charge: {
      findUnique: jest.fn(async () => stored),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        stored = makeCharge({ ...(data as Partial<ChargeRecord>), ...opts.created });
        return stored;
      }),
      update: jest.fn(async ({ data }: { data: Partial<ChargeRecord> }) => {
        stored = { ...(stored ?? makeCharge(opts.created)), ...data } as ChargeRecord;
        return stored;
      }),
    },
  };
  return { db, charge: () => stored };
}

type Db = ReturnType<typeof makeDb>["db"];

function makeService(db: Db) {
  return new CheckoutService({ db } as unknown as PrismaService);
}

describe("CheckoutService — contrato de falhas do gateway (503 amigável, mínimo, callback, retry)", () => {
  const originalKey = process.env.ASAAS_API_KEY;
  const originalDomain = process.env.ASAAS_CALLBACK_DOMAIN;
  const originalAppUrl = process.env.APP_PUBLIC_URL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.ASAAS_API_KEY = "$aact_test_FAKE";
    delete process.env.ASAAS_CALLBACK_DOMAIN;
    delete process.env.APP_PUBLIC_URL;
  });

  afterEach(() => {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("ASAAS_API_KEY", originalKey);
    restore("ASAAS_CALLBACK_DOMAIN", originalDomain);
    restore("APP_PUBLIC_URL", originalAppUrl);
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  // Caso 1
  it("createCustomer 401: 503 amigável sem vazar detalhes, RECONCILE e nenhum POST de pagamento", async () => {
    const calls = useFetchQueue([
      { status: 401, body: { errors: [{ description: "unauthorized" }] } },
    ]);
    const { db, charge } = makeDb();

    const error = await makeService(db).create(input()).catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    const message = (error as HttpException).message;
    expect(message).toContain("fale com a autoescola");
    expect(message).not.toContain("unauthorized");
    expect(message).not.toContain("Asaas");
    expect(message).not.toContain("401");
    expect(customerPosts(calls)).toHaveLength(1);
    expect(paymentPosts(calls)).toHaveLength(0);
    expect(charge()?.gatewayState).toBe("RECONCILE");
  });

  // Caso 2
  it("createPayment 401: exatamente um POST de pagamento, sem retry, 503 + RECONCILE", async () => {
    const calls = useFetchQueue([
      { status: 200, body: { data: [] } },
      { status: 401, body: { errors: [{ description: "unauthorized" }] } },
      { status: 200, body: { data: [] } },
    ]);
    const seed = makeCharge({
      asaasCustomerId: "cus-1",
      gatewayState: "CUSTOMER_CREATED",
      method: input().method,
    });
    const { db, charge } = makeDb({ seed });

    const error = await makeService(db).create(input()).catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).message).toContain("fale com a autoescola");
    expect(paymentPosts(calls)).toHaveLength(1);
    expect(charge()?.gatewayState).toBe("RECONCILE");
  });

  // Caso 3
  it("rede/timeout no createPayment + reconciliação encontra: sucesso, um POST e nenhuma cobrança duplicada", async () => {
    const calls = useFetchQueue([
      { networkError: true },
      {
        status: 200,
        body: { data: [{ id: "pay-9", invoiceUrl: "https://asaas.test/boleto-9" }] },
      },
    ]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    const result = await makeService(db).create(input());

    expect(result.publicToken).toBe(charge()?.publicToken);
    expect(paymentPosts(calls)).toHaveLength(1);
    expect(db.charge.create).toHaveBeenCalledTimes(1);
    expect(charge()?.gatewayState).toBe("READY");
    expect(charge()?.asaasPaymentId).toBe("pay-9");
  });

  // Caso 4
  it("rede/timeout + reconciliação vazia: nenhum retry automático de POST, 503 + RECONCILE", async () => {
    const calls = useFetchQueue([{ networkError: true }, { status: 200, body: { data: [] } }]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    const error = await makeService(db).create(input()).catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect(paymentPosts(calls)).toHaveLength(1);
    expect(charge()?.gatewayState).toBe("RECONCILE");
  });

  // Caso 5
  it("400 de domínio com callback: retry único sem callback cria a cobrança e limpa a falha", async () => {
    process.env.APP_PUBLIC_URL = "https://app.destak.com.br";
    process.env.ASAAS_CALLBACK_DOMAIN = "app.destak.com.br";
    const calls = useFetchQueue([
      { status: 400, body: DOMAIN_ERROR_BODY },
      { status: 200, body: { data: [] } },
      { status: 200, body: { id: "pay-1", invoiceUrl: "https://asaas.test/fatura-1" } },
    ]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    const result = await makeService(db).create(input({ method: "CREDIT_CARD" }));

    expect(result.publicToken).toBe(charge()?.publicToken);
    const posts = paymentPosts(calls);
    expect(posts).toHaveLength(2);
    expect(posts[0]?.bodyJson?.callback).toEqual({
      successUrl: `https://app.destak.com.br/pagamento/${charge()?.publicToken}`,
      autoRedirect: true,
    });
    expect(posts[1]?.bodyJson && "callback" in posts[1].bodyJson).toBe(false);
    expect(charge()?.gatewayState).toBe("READY");
    expect(charge()?.gatewayError).toBeNull();
    expect(charge()?.asaasPaymentId).toBe("pay-1");
  });

  // Caso 6
  it("400 de domínio nos dois POSTs: exatamente duas tentativas, 503 + RECONCILE", async () => {
    process.env.APP_PUBLIC_URL = "https://app.destak.com.br";
    process.env.ASAAS_CALLBACK_DOMAIN = "app.destak.com.br";
    const calls = useFetchQueue([
      { status: 400, body: DOMAIN_ERROR_BODY },
      { status: 200, body: { data: [] } },
      { status: 400, body: DOMAIN_ERROR_BODY },
      { status: 200, body: { data: [] } },
    ]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    const error = await makeService(db)
      .create(input({ method: "CREDIT_CARD" }))
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect(paymentPosts(calls)).toHaveLength(2);
    expect(charge()?.gatewayState).toBe("RECONCILE");
  });

  // Caso 7
  it("outro 400 (callback enviado): exatamente uma tentativa e nenhuma repetição", async () => {
    process.env.APP_PUBLIC_URL = "https://app.destak.com.br";
    process.env.ASAAS_CALLBACK_DOMAIN = "app.destak.com.br";
    const calls = useFetchQueue([
      { status: 400, body: { errors: [{ description: "Campo customer inválido" }] } },
      { status: 200, body: { data: [] } },
    ]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    const error = await makeService(db)
      .create(input({ method: "CREDIT_CARD" }))
      .catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect(paymentPosts(calls)).toHaveLength(1);
    expect(charge()?.gatewayState).toBe("RECONCILE");
  });

  // Caso 8
  it("priceCents 499: 400 acionável contendo R$ 5,00 e nenhuma chamada ao gateway", async () => {
    const calls = useFetchQueue([]);
    const { db } = makeDb({ plan: { priceCents: 499 } });

    const error = await makeService(db).create(input()).catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(400);
    expect((error as HttpException).message).toContain("R$ 5,00");
    expect(calls).toHaveLength(0);
  });

  // Caso 9
  it("priceCents 500: fluxo continua normalmente até o gateway", async () => {
    const calls = useFetchQueue([
      { status: 200, body: { id: "cus-1" } },
      { status: 200, body: { id: "pay-1", invoiceUrl: "https://asaas.test/boleto-1" } },
    ]);
    const { db, charge } = makeDb({ plan: { priceCents: 500 } });

    const result = await makeService(db).create(input());

    expect(result.publicToken).toBe(charge()?.publicToken);
    expect(customerPosts(calls)).toHaveLength(1);
    expect(paymentPosts(calls)).toHaveLength(1);
  });

  // Caso 10
  it("sem ASAAS_CALLBACK_DOMAIN: primeiro POST não contém a chave callback", async () => {
    const calls = useFetchQueue([
      { status: 200, body: { id: "pay-1", invoiceUrl: "https://asaas.test/fatura-1" } },
    ]);
    const { db } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    await makeService(db).create(input({ method: "CREDIT_CARD" }));

    const posts = paymentPosts(calls);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.bodyJson && !("callback" in posts[0].bodyJson)).toBe(true);
  });

  // Caso 11
  it("ASAAS_CALLBACK_DOMAIN igual ao hostname da APP_PUBLIC_URL: POST contém callback.successUrl correto", async () => {
    process.env.APP_PUBLIC_URL = "https://app.destak.com.br";
    process.env.ASAAS_CALLBACK_DOMAIN = "app.destak.com.br";
    const calls = useFetchQueue([
      { status: 200, body: { id: "pay-1", invoiceUrl: "https://asaas.test/fatura-1" } },
    ]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    await makeService(db).create(input({ method: "CREDIT_CARD" }));

    const posts = paymentPosts(calls);
    expect(posts[0]?.bodyJson?.callback).toEqual({
      successUrl: `https://app.destak.com.br/pagamento/${charge()?.publicToken}`,
      autoRedirect: true,
    });
  });

  // Caso 12
  it("ASAAS_CALLBACK_DOMAIN divergente do hostname: POST não contém callback", async () => {
    process.env.APP_PUBLIC_URL = "https://app.destak.com.br";
    process.env.ASAAS_CALLBACK_DOMAIN = "outro.host.com";
    const calls = useFetchQueue([
      { status: 200, body: { id: "pay-1", invoiceUrl: "https://asaas.test/fatura-1" } },
    ]);
    const { db } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    await makeService(db).create(input({ method: "CREDIT_CARD" }));

    const posts = paymentPosts(calls);
    expect(posts[0]?.bodyJson && !("callback" in posts[0].bodyJson)).toBe(true);
  });

  // Caso 13
  it("APP_PUBLIC_URL inválida: pagamento segue sem callback, com warning interno", async () => {
    const warnSpy = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    process.env.APP_PUBLIC_URL = "não-é-url";
    process.env.ASAAS_CALLBACK_DOMAIN = "app.destak.com.br";
    const calls = useFetchQueue([
      { status: 200, body: { id: "pay-1", invoiceUrl: "https://asaas.test/fatura-1" } },
    ]);
    const { db, charge } = makeDb({
      created: { asaasCustomerId: "cus-1", gatewayState: "CUSTOMER_CREATED" },
    });

    const result = await makeService(db).create(input({ method: "CREDIT_CARD" }));

    expect(result.publicToken).toBe(charge()?.publicToken);
    const posts = paymentPosts(calls);
    expect(posts[0]?.bodyJson && !("callback" in posts[0].bodyJson)).toBe(true);
    expect(warnSpy).toHaveBeenCalled();
  });

  // Caso 14
  it("falha ao gravar gatewayError: ainda retorna o 503 amigável, sem 500 secundário", async () => {
    useFetchQueue([{ status: 401, body: { errors: [{ description: "unauthorized" }] } }]);
    const { db } = makeDb();
    db.charge.update.mockRejectedValueOnce(new Error("db indisponível"));

    const error = await makeService(db).create(input()).catch((cause) => cause);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).message).toContain("fale com a autoescola");
  });
});
