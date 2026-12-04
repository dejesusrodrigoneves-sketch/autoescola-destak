import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";

/**
 * E2E de fumaça. Roda contra BASE_URL (padrão http://localhost:5173) e precisa
 * da API no ar (VITE_API_URL). Instalar os browsers uma vez:
 *   npx playwright install chromium
 */
const config: PlaywrightTestConfig = {
  testDir: "./e2e",
  timeout: 30_000,
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:5173",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  // Sobe o Vite sozinho; em CI nunca reutiliza servidor de outra execucao.
  webServer: {
    command: "pnpm dev --port 5173 --strictPort",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
};

export default defineConfig(config);
