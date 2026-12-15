import { readFileSync } from "node:fs";
import { join } from "node:path";

const repoRoot = join(__dirname, "..", "..", "..", "..");
const read = (relative: string) => readFileSync(join(repoRoot, relative), "utf8");

describe("railway.json — deploy com migration comprovada", () => {
  const railway = JSON.parse(read("railway.json")) as {
    deploy: Record<string, unknown>;
  };

  it("roda prisma migrate deploy e regenera o client antes de subir a API (plano 2026-12-14)", () => {
    const command = String(railway.deploy.preDeployCommand);
    expect(command).toBe(
      "pnpm --filter @destak/api exec prisma migrate deploy && pnpm --filter @destak/api exec prisma generate",
    );
    // O generate precisa vir DEPOIS do migrate: elimina a janela "imagem com
    // client velho + banco recém-migrado" (P2028 / validação de colunas novas).
    expect(command.indexOf("migrate deploy")).toBeLessThan(command.indexOf("prisma generate"));
  });

  it("start path, réplica única e healthcheck corretos", () => {
    expect(railway.deploy.startCommand).toBe("node apps/api/dist/main.js");
    expect(railway.deploy.numReplicas).toBe(1);
    expect(railway.deploy.healthcheckPath).toBe("/health");
  });

  it("não executa seed automático em produção", () => {
    expect(String(railway.deploy.preDeployCommand)).not.toContain("seed");
  });
});

describe("docs de deploy — URLs atuais do Asaas e da API", () => {
  const setup = read("docs/ops/railway-setup.md");
  const envExample = read(".env.example");

  it("não usa base de produção com /v3", () => {
    expect(setup).not.toContain("https://api.asaas.com/v3");
  });

  it("webhook usa o prefixo /api/v1", () => {
    expect(setup).not.toContain("/api/webhooks/asaas");
    expect(setup).toContain("/api/v1/webhooks/asaas");
  });

  it("VITE_API_URL de produção inclui /api/v1", () => {
    expect(setup).toContain("VITE_API_URL=https://api.destak.com.br/api/v1");
  });

  it("exemplo de base de produção sem /v3", () => {
    expect(setup).toContain("ASAAS_BASE_URL=https://api.asaas.com");
  });

  it("preDeployCommand documentado usa o pnpm do monorepo", () => {
    expect(setup).toContain("pnpm --filter @destak/api exec prisma migrate deploy");
  });

  it(".env.example documenta o token de 32-255 caracteres", () => {
    expect(envExample).toMatch(/ASAAS_WEBHOOK_TOKEN[\s\S]{0,200}32/);
    expect(envExample).toMatch(/32[–-]255|32 a 255/);
  });

  it("nenhum segredo real nos arquivos versionados", () => {
    for (const content of [setup, envExample, read("README.md")]) {
      expect(content).not.toMatch(/\$aact_(prod|hmlg)_[A-Za-z0-9]/);
    }
  });
});
