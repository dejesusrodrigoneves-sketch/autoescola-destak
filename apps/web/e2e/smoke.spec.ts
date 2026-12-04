import { expect, test } from "@playwright/test";

test.describe("fumaça", () => {
  test("landing carrega com título e botão de área de login", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle(/Destak/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /área de login|entrar/i }).first(),
    ).toBeVisible();
  });

  test("rota inexistente cai na página 404", async ({ page }) => {
    await page.goto("/rota-que-nao-existe");

    await expect(page.getByText(/404/i)).toBeVisible();
  });

  test("página de privacidade é pública", async ({ page }) => {
    await page.goto("/privacidade");

    await expect(
      page.getByRole("heading", { name: /política de privacidade/i }),
    ).toBeVisible();
  });
});
