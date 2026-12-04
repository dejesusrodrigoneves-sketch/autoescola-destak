import { expect, test, type Page } from "@playwright/test";

/**
 * Fluxo production-like do checkout: a fronteira HTTP da API e mockada pelo
 * proprio Playwright (nenhuma credencial/cobranca real). O app web roda de
 * verdade no Vite (webServer do playwright.config).
 */

const plan = {
  id: "plan-e2e",
  name: "Plano E2E",
  category: "B",
  description: null,
  priceCents: 10000,
  maxInstallments: 1,
  includes: ["e2e"],
  highlight: false,
};

const chargeBase = {
  publicToken: "tok-e2e",
  status: "PENDING",
  method: "BOLETO",
  amountCents: 10000,
  dueDate: "2026-12-10T00:00:00.000Z",
  paidAt: null,
  invoiceUrl: "https://invoice.exemplo/pay-e2e",
  pixPayload: null,
  buyerName: "Aluno E2E",
  planName: "Plano E2E",
  planCategory: "B",
  description: null,
};

async function mockPlans(page: Page) {
  await page.route("**/api/v1/public/plans", (route) => route.fulfill({ json: [plan] }));
}

async function fillCheckout(page: Page) {
  await page.goto("/comprar/plan-e2e");
  await page.getByLabel(/nome completo/i).fill("Aluno E2E");
  await page.getByLabel(/cpf/i).fill("52998224725");
  await page.getByLabel(/whatsapp com ddd/i).fill("11999999999");
  await page.locator('input[type="checkbox"]').check();
}

test("retry do mesmo payload reutiliza a idempotencyKey", async ({ page }) => {
  const bodies: { idempotencyKey?: string }[] = [];

  await mockPlans(page);
  await page.route("**/api/v1/public/charges/tok-e2e", (route) =>
    route.fulfill({ json: { ...chargeBase, method: "PIX", pixPayload: "pix-e2e" } }),
  );
  await page.route("**/api/v1/public/checkout", async (route) => {
    bodies.push(route.request().postDataJSON() as { idempotencyKey?: string });

    if (bodies.length === 1) {
      // Falha temporaria: o retry nao pode criar outra cobranca.
      await route.fulfill({ status: 500, json: { message: "falha temporária" } });
      return;
    }

    await route.fulfill({
      status: 201,
      json: {
        id: "charge-e2e",
        publicToken: "tok-e2e",
        status: "PENDING",
        method: "PIX",
        amountCents: 10000,
        installments: 1,
        dueDate: null,
        redirectUrl: null,
        invoiceUrl: null,
        pixPayload: "pix-e2e",
      },
    });
  });

  await fillCheckout(page);

  const submit = page.getByRole("button", { name: "Ir para o pagamento", exact: true });
  await submit.click();
  await expect(page.getByRole("alert")).toContainText(/falha|tente|erro/i);

  await submit.click();
  await expect(page).toHaveURL(/\/pagamento\/tok-e2e/);

  expect(bodies).toHaveLength(2);
  expect(bodies[0]?.idempotencyKey).toBeTruthy();
  expect(bodies[1]?.idempotencyKey).toBe(bodies[0]?.idempotencyKey);
});

test("boleto cancelado nao expõe CTA de pagamento", async ({ page }) => {
  await page.route("**/api/v1/public/charges/tok-e2e", (route) =>
    route.fulfill({ json: { ...chargeBase, status: "CANCELED" } }),
  );

  await page.goto("/pagamento/tok-e2e");

  await expect(page.getByRole("heading", { name: "cancelado" })).toBeVisible();
  await expect(page.getByRole("link", { name: /abrir no asaas/i })).toHaveCount(0);
  await expect(page.getByText(/fale com a autoescola para gerar uma nova/i)).toBeVisible();
});

test("estorno parcial nao oferece pagar de novo", async ({ page }) => {
  await page.route("**/api/v1/public/charges/tok-e2e", (route) =>
    route.fulfill({ json: { ...chargeBase, status: "PARTIALLY_REFUNDED" } }),
  );

  await page.goto("/pagamento/tok-e2e");

  await expect(page.getByRole("heading", { name: "estorno parcial" })).toBeVisible();
  await expect(page.getByRole("link", { name: /abrir no asaas/i })).toHaveCount(0);
});
