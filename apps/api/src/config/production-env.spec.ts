import { validateProductionEnv } from "./production-env";

const validEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  JWT_SECRET: "x".repeat(48),
  DATABASE_URL: "postgresql://pooler.supabase.com:6543/postgres",
  DIRECT_URL: "postgresql://db.supabase.co:5432/postgres",
  APP_PUBLIC_URL: "https://www.destak.com.br",
  API_PUBLIC_URL: "https://api.destak.com.br",
  CORS_ORIGINS: "https://www.destak.com.br,https://destak.com.br",
  ASAAS_BASE_URL: "https://api.asaas.com",
  ASAAS_API_KEY: "$aact_prod_FAKE",
  ASAAS_WEBHOOK_TOKEN: "w".repeat(64),
};

function expectInvalid(override: NodeJS.ProcessEnv, pattern: RegExp) {
  expect(() => validateProductionEnv({ ...validEnv, ...override })).toThrow(pattern);
}

describe("validateProductionEnv — boot fail-fast", () => {
  it("aceita configuração de produção válida", () => {
    expect(() => validateProductionEnv(validEnv)).not.toThrow();
  });

  it("não exige nada fora de produção", () => {
    expect(() => validateProductionEnv({ NODE_ENV: "development" })).not.toThrow();
    expect(() => validateProductionEnv({ NODE_ENV: "test" })).not.toThrow();
    expect(() => validateProductionEnv({})).not.toThrow();
  });

  it("rejeita JWT ausente, curto ou fallback de desenvolvimento", () => {
    expectInvalid({ JWT_SECRET: undefined }, /JWT_SECRET/);
    expectInvalid({ JWT_SECRET: "curto" }, /JWT_SECRET/);
    expectInvalid({ JWT_SECRET: "dev-only-insecure-secret" }, /JWT_SECRET/);
  });

  it("rejeita banco ausente", () => {
    expectInvalid({ DATABASE_URL: undefined }, /DATABASE_URL/);
    expectInvalid({ DIRECT_URL: undefined }, /DIRECT_URL/);
  });

  it("rejeita URLs públicas HTTP ou localhost", () => {
    expectInvalid({ APP_PUBLIC_URL: "http://www.destak.com.br" }, /APP_PUBLIC_URL/);
    expectInvalid({ APP_PUBLIC_URL: "https://localhost:5173" }, /APP_PUBLIC_URL/);
    expectInvalid({ API_PUBLIC_URL: "http://api.destak.com.br" }, /API_PUBLIC_URL/);
    expectInvalid({ API_PUBLIC_URL: "https://127.0.0.1:3000" }, /API_PUBLIC_URL/);
  });

  it("rejeita CORS vazio ou com localhost", () => {
    expectInvalid({ CORS_ORIGINS: "" }, /CORS_ORIGINS/);
    expectInvalid({ CORS_ORIGINS: undefined }, /CORS_ORIGINS/);
    expectInvalid({ CORS_ORIGINS: "https://localhost:5173" }, /CORS_ORIGINS/);
  });

  it("rejeita ASAAS_BASE_URL com /v3 ou sandbox", () => {
    expectInvalid({ ASAAS_BASE_URL: "https://api.asaas.com/v3" }, /ASAAS_BASE_URL/);
    expectInvalid({ ASAAS_BASE_URL: "https://api-sandbox.asaas.com" }, /ASAAS_BASE_URL/);
    expectInvalid({ ASAAS_BASE_URL: "https://sandbox.asaas.com/api/v3" }, /ASAAS_BASE_URL/);
  });

  it("rejeita chave de homologação em produção", () => {
    expectInvalid({ ASAAS_API_KEY: "$aact_hmlg_FAKE" }, /ASAAS_API_KEY/);
    expectInvalid({ ASAAS_API_KEY: "chave-qualquer" }, /ASAAS_API_KEY/);
  });

  it("permite homologação sem cobrança: sem API key e sem base configurada", () => {
    expect(() =>
      validateProductionEnv({ ...validEnv, ASAAS_API_KEY: undefined, ASAAS_BASE_URL: undefined }),
    ).not.toThrow();
  });

  it("rejeita webhook token curto, longo ou com espaços", () => {
    expectInvalid({ ASAAS_WEBHOOK_TOKEN: "curto" }, /ASAAS_WEBHOOK_TOKEN/);
    expectInvalid({ ASAAS_WEBHOOK_TOKEN: "w".repeat(256) }, /ASAAS_WEBHOOK_TOKEN/);
    expectInvalid({ ASAAS_WEBHOOK_TOKEN: `${"w".repeat(40)} com-espaco` }, /ASAAS_WEBHOOK_TOKEN/);
    expectInvalid({ ASAAS_WEBHOOK_TOKEN: undefined }, /ASAAS_WEBHOOK_TOKEN/);
  });
});
