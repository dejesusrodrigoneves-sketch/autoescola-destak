import { ValidationPipe, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { randomBytes, randomUUID } from "node:crypto";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
import { WebhookRetryService } from "../src/payments/webhook-retry.service";
import type { PrismaClient } from "@prisma/client";

/**
 * E2E production-like: HTTP real -> Nest -> Postgres de DESENVOLVIMENTO, com
 * Asaas/Evolution mockados na fronteira HTTP (fetch). Nenhuma credencial real.
 *
 * Dados isolados por sufixo de execucao e removidos no afterAll. Em CI o mesmo
 * teste roda contra um Postgres efemero de service container.
 */

const RUN = randomBytes(4).toString("hex");
const WEBHOOK_TOKEN = `e2e-${RUN}-${"t".repeat(40)}`;
const evt = (name: string) => `e2e-${RUN}-${name}`;

/** Um paymentId por cobranca (asaasPaymentId e unico no banco). */
const paymentIdFor = (externalReference: string) => `pay_e2e_${externalReference}`;

const jsonResponse = (body: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => body,
});

function mockGatewayFetch() {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (method === "POST" && url.endsWith("/v3/customers")) {
      return jsonResponse({ id: `cus_e2e_${RUN}` });
    }
    if (method === "POST" && url.endsWith("/v3/payments")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        value?: number;
        billingType?: string;
        externalReference?: string;
      };
      const paymentId = paymentIdFor(body.externalReference ?? RUN);
      return jsonResponse({
        id: paymentId,
        status: "PENDING",
        value: body.value,
        billingType: body.billingType,
        invoiceUrl: `https://invoice.exemplo/${paymentId}`,
        bankSlipUrl: `https://invoice.exemplo/${paymentId}`,
      });
    }
    if (url.includes("/pixQrCode")) {
      return jsonResponse({ encodedImage: "", payload: `pix-e2e-${RUN}` });
    }
    if (url.includes("evolution") || url.includes("/message/send")) {
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ errors: [{ description: `mock sem rota: ${method} ${url}` }] }, false, 404);
  }) as unknown as typeof fetch;
}

describe("Fluxo financeiro production-like (e2e)", () => {
  let app: INestApplication;
  let db: PrismaClient;
  let planId: string;
  const chargeIds: string[] = [];
  const originalFetch = global.fetch;

  const postWebhook = (body: Record<string, unknown>, token: string | undefined = WEBHOOK_TOKEN) =>
    request(app.getHttpServer())
      .post("/api/v1/webhooks/asaas")
      .set("asaas-access-token", token ?? "")
      .send(body);

  const chargeById = (id: string) => db.charge.findUnique({ where: { id } });
  const notificationsFor = (chargeId: string) =>
    db.notificationLog.count({ where: { relatedType: "Charge", relatedId: chargeId } });

  beforeAll(async () => {
    process.env.ASAAS_WEBHOOK_TOKEN = WEBHOOK_TOKEN;
    process.env.ASAAS_API_KEY = "$aact_test_E2E_FAKE";
    process.env.ASAAS_BASE_URL = "https://api-sandbox.asaas.com";
    mockGatewayFetch();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1", { exclude: ["health"] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();

    const prisma = app.get(PrismaService);
    if (!prisma.db) throw new Error("E2E precisa do Postgres de desenvolvimento disponível");
    db = prisma.db;

    // Resíduos de execuções anteriores (RUN antigo) não podem afetar esta.
    const oldPlans = await db.plan.findMany({
      where: { name: { startsWith: "Plano E2E " } },
      select: { id: true },
    });
    const oldPlanIds = oldPlans.map((plan) => plan.id);
    const oldCharges = await db.charge.findMany({
      where: { planId: { in: oldPlanIds } },
      select: { id: true },
    });
    const oldChargeIds = oldCharges.map((charge) => charge.id);
    await db.notificationLog.deleteMany({ where: { relatedId: { in: oldChargeIds } } });
    await db.refund.deleteMany({ where: { chargeId: { in: oldChargeIds } } });
    await db.webhookEvent.deleteMany({ where: { eventId: { startsWith: "e2e-" } } });
    await db.charge.deleteMany({ where: { id: { in: oldChargeIds } } });
    await db.plan.deleteMany({ where: { id: { in: oldPlanIds } } });

    const plan = await db.plan.create({
      data: {
        name: `Plano E2E ${RUN}`,
        category: "B",
        priceCents: 10000,
        maxInstallments: 1,
        includes: ["e2e"],
        active: true,
      },
    });
    planId = plan.id;
  }, 60_000);

  afterAll(async () => {
    await db.notificationLog.deleteMany({ where: { relatedId: { in: chargeIds } } });
    await db.refund.deleteMany({ where: { chargeId: { in: chargeIds } } });
    await db.webhookEvent.deleteMany({ where: { eventId: { startsWith: `e2e-${RUN}-` } } });
    await db.charge.deleteMany({ where: { id: { in: chargeIds } } });
    await db.plan.deleteMany({ where: { id: planId } });
    global.fetch = originalFetch;
    await app.close();
  }, 60_000);

  async function checkout(method: "PIX" | "BOLETO" | "CREDIT_CARD") {
    const response = await request(app.getHttpServer())
      .post("/api/v1/public/checkout")
      .send({
        idempotencyKey: randomUUID(),
        planId,
        name: "Aluno E2E",
        cpf: "52998224725",
        phone: "11999999999",
        method,
        birthDate: "1990-04-12",
        address: "Rua das Flores",
        addressNumber: "123",
        province: "Centro",
        postalCode: "22010-000",
        city: "Rio de Janeiro",
        state: "RJ",
        consentTerms: true,
        consentWhatsapp: true,
      })
      .expect(201);

    chargeIds.push(response.body.id as string);
    return response.body as { id: string; publicToken: string };
  }

  function receivedBody(eventId: string, charge: { externalReference: string }) {
    return {
      id: eventId,
      event: "PAYMENT_RECEIVED",
      dateCreated: "2026-11-30 10:00:00",
      payment: {
        id: paymentIdFor(charge!.externalReference),
        externalReference: charge.externalReference,
        status: "RECEIVED",
        value: 100,
        billingType: "PIX",
        creditCard: { creditCardNumber: "5162306219378829" },
        creditCardToken: "nunca-persistir",
      },
    };
  }

  it("checkout → CONFIRMED não paga → RECEIVED paga uma vez → duplicata sem efeito", async () => {
    const { id } = await checkout("PIX");
    const charge = await chargeById(id);
    expect(charge?.status).toBe("PENDING");
    expect(charge?.amountCents).toBe(10000);

    await postWebhook({
      id: evt("confirmed"),
      event: "PAYMENT_CONFIRMED",
      payment: { id: paymentIdFor(charge!.externalReference), externalReference: charge!.externalReference, status: "CONFIRMED", value: 100, billingType: "PIX" },
    }).expect(200);

    expect((await chargeById(id))?.status).toBe("PENDING");
    expect(await notificationsFor(id)).toBe(0);

    await postWebhook(receivedBody(evt("received"), charge!)).expect(200);

    const paid = await chargeById(id);
    expect(paid?.status).toBe("PAID");
    expect(paid?.paidAt).not.toBeNull();
    // D1 (2026-12-10): PAID enfileira DUAS mensagens por cobrança — escola +
    // aluno (dedupeKey :school/:aluno). Duplicata do webhook não soma.
    expect(await notificationsFor(id)).toBe(2);

    // Payload persistido sanitizado: sem cartao nem token.
    const event = await db.webhookEvent.findUnique({ where: { eventId: evt("received") } });
    expect(JSON.stringify(event?.payload)).not.toContain("creditCardToken");
    expect(JSON.stringify(event?.payload)).not.toContain("5162306219378829");

    await postWebhook(receivedBody(evt("received"), charge!)).expect(200);

    expect((await chargeById(id))?.status).toBe("PAID");
    expect(await notificationsFor(id)).toBe(2);
  }, 60_000);

  it("estorno parcial acumula até REFUNDED preservando os itens", async () => {
    const { id } = await checkout("PIX");
    const charge = await chargeById(id);
    await postWebhook(receivedBody(evt("received-refund"), charge!)).expect(200);

    await postWebhook({
      id: evt("partial-1"),
      event: "PAYMENT_PARTIALLY_REFUNDED",
      payment: {
        id: paymentIdFor(charge!.externalReference),
        externalReference: charge!.externalReference,
        refunds: [{ id: `ref_e2e_${RUN}_1`, status: "DONE", value: 40 }],
      },
    }).expect(200);

    expect((await chargeById(id))?.status).toBe("PARTIALLY_REFUNDED");

    await postWebhook({
      id: evt("partial-2"),
      event: "PAYMENT_PARTIALLY_REFUNDED",
      payment: {
        id: paymentIdFor(charge!.externalReference),
        externalReference: charge!.externalReference,
        refunds: [
          { id: `ref_e2e_${RUN}_1`, status: "DONE", value: 40 },
          { id: `ref_e2e_${RUN}_2`, status: "DONE", value: 60 },
        ],
      },
    }).expect(200);

    expect((await chargeById(id))?.status).toBe("REFUNDED");
    expect(await db.refund.count({ where: { chargeId: id, status: "DONE" } })).toBe(2);
  }, 60_000);

  it("boleto cancelado vira CANCELED e chargeback não muda o financeiro", async () => {
    const { id: boletoId } = await checkout("BOLETO");
    const boleto = await chargeById(boletoId);

    await postWebhook({
      id: evt("slip-cancelled"),
      event: "PAYMENT_BANK_SLIP_CANCELLED",
      payment: { id: paymentIdFor(boleto!.externalReference), externalReference: boleto!.externalReference, billingType: "BOLETO" },
    }).expect(200);

    expect((await chargeById(boletoId))?.status).toBe("CANCELED");

    const { id: pixId } = await checkout("PIX");
    const pix = await chargeById(pixId);
    await postWebhook(receivedBody(evt("received-chargeback"), pix!)).expect(200);

    await postWebhook({
      id: evt("chargeback"),
      event: "PAYMENT_CHARGEBACK_REQUESTED",
      payment: {
        id: paymentIdFor(pix!.externalReference),
        externalReference: pix!.externalReference,
        chargeback: { status: "REQUESTED", reason: "NEW_FUTURE_REASON" },
      },
    }).expect(200);

    const flagged = await chargeById(pixId);
    expect(flagged?.chargebackStatus).toBe("REQUESTED");
    expect(flagged?.chargebackReason).toBe("NEW_FUTURE_REASON");
    expect(flagged?.status).toBe("PAID");
    expect(await notificationsFor(pixId)).toBe(2);
  }, 60_000);

  it("worker × entrega simultânea: um único efeito", async () => {
    const { id } = await checkout("PIX");
    const charge = await chargeById(id);
    const body = receivedBody(evt("race"), charge!);

    // Evento fica FAILED (como se uma entrega anterior tivesse quebrado).
    await db.webhookEvent.create({
      data: {
        eventId: evt("race"),
        payload: body,
        status: "FAILED",
        nextRetryAt: new Date(Date.now() - 1000),
      },
    });

    const retry = app.get(WebhookRetryService);
    const [, delivery] = await Promise.all([
      retry.flushDue(new Date()),
      postWebhook(body).expect(200),
    ]);

    expect(delivery.body.received).toBe(true);
    expect((await chargeById(id))?.status).toBe("PAID");
    expect(await notificationsFor(id)).toBe(2);

    // Conflito de transacao na corrida e legitimo: o perdedor volta para FAILED
    // e o worker conclui depois. O efeito financeiro continua unico.
    let event = await db.webhookEvent.findUnique({ where: { eventId: evt("race") } });
    for (let attempt = 0; attempt < 3 && event?.status === "FAILED"; attempt += 1) {
      await db.webhookEvent.update({
        where: { eventId: evt("race") },
        data: { nextRetryAt: new Date(Date.now() - 1000) },
      });
      await retry.flushDue(new Date());
      event = await db.webhookEvent.findUnique({ where: { eventId: evt("race") } });
    }

    expect(event?.status).toBe("PROCESSED");
    expect(event?.processingAt).toBeNull();
    expect((await chargeById(id))?.status).toBe("PAID");
    expect(await notificationsFor(id)).toBe(2);
  }, 60_000);
});
