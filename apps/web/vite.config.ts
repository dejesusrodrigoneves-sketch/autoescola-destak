/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // O .env fica na raiz do monorepo, nao em apps/web. Sem isto, VITE_API_URL
  // nao e carregado e as chamadas caem no fallback relativo (/api/v1 -> Vite).
  envDir: fileURLToPath(new URL("../../", import.meta.url)),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@destak/shared": fileURLToPath(
        new URL("../../packages/shared/src/index.ts", import.meta.url),
      ),
    },
  },
  server: {
    port: 5173,
  },
  ssr: {
    // O pacote compartilhado e consumido do fonte, para o build do site nao
    // depender de `packages/shared/dist` ter sido gerado antes.
    noExternal: ["@destak/shared"],
  },
  build: {
    outDir: "dist",
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/setupTests.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // asaas-tokenize.test.ts foi neutralizado (so comentario) quando o cartao
    // passou para a fatura hospedada do Asaas; o vitest nao aceita suite vazia.
    exclude: ["src/lib/asaas-tokenize.test.ts", "e2e/**"],
  },
});
