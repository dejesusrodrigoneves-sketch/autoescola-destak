import { refreshCookieOptions, validateRuntimeEnv } from "./env";

const validEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  JWT_SECRET: "x".repeat(48),
  DATABASE_URL: "postgresql://pooler.supabase.com:6543/postgres",
  DIRECT_URL: "postgresql://db.supabase.co:5432/postgres",
  APP_PUBLIC_URL: "https://www.destak.com.br",
  API_PUBLIC_URL: "https://api.destak.com.br",
  CORS_ORIGINS: "https://www.destak.com.br,https://destak.com.br",
  COOKIE_DOMAIN: ".destak.com.br",
  ASAAS_BASE_URL: "https://api.asaas.com",
  ASAAS_API_KEY: "$aact_prod_FAKE",
  ASAAS_WEBHOOK_TOKEN: "w".repeat(64),
  EVOLUTION_BASE_URL: "https://evolution.destak.com.br",
  EVOLUTION_API_KEY: "fake-evolution-key",
  EVOLUTION_INSTANCE: "destak",
};

describe("validateRuntimeEnv", () => {
  it("aceita produção válida com cookie domain e Evolution", () => {
    expect(() => validateRuntimeEnv(validEnv)).not.toThrow();
  });

  it("aceita produção com WhatsApp explicitamente desabilitado", () => {
    expect(() =>
      validateRuntimeEnv({
        ...validEnv,
        EVOLUTION_BASE_URL: undefined,
        EVOLUTION_API_KEY: undefined,
        WHATSAPP_ENABLED: "false",
      }),
    ).not.toThrow();
  });

  it("rejeita Evolution ausente sem WHATSAPP_ENABLED=false", () => {
    expect(() =>
      validateRuntimeEnv({ ...validEnv, EVOLUTION_BASE_URL: undefined }),
    ).toThrow(/WHATSAPP_ENABLED|EVOLUTION/);
  });

  it("rejeita hosts públicos fora do COOKIE_DOMAIN", () => {
    expect(() =>
      validateRuntimeEnv({ ...validEnv, APP_PUBLIC_URL: "https://www.outro-dominio.com" }),
    ).toThrow(/COOKIE_DOMAIN/);
    expect(() =>
      validateRuntimeEnv({ ...validEnv, API_PUBLIC_URL: "https://api.outro-dominio.com" }),
    ).toThrow(/COOKIE_DOMAIN/);
  });

  it("rejeita COOKIE_DOMAIN ausente em produção", () => {
    expect(() => validateRuntimeEnv({ ...validEnv, COOKIE_DOMAIN: undefined })).toThrow(
      /COOKIE_DOMAIN/,
    );
  });

  it("delega as regras de produção já existentes", () => {
    expect(() => validateRuntimeEnv({ ...validEnv, JWT_SECRET: "curto" })).toThrow(/JWT_SECRET/);
    expect(() => validateRuntimeEnv({ ...validEnv, ASAAS_BASE_URL: "https://api.asaas.com/v3" }))
      .toThrow(/ASAAS_BASE_URL/);
  });

  it("não exige nada fora de produção", () => {
    expect(() => validateRuntimeEnv({ NODE_ENV: "development" })).not.toThrow();
    expect(() => validateRuntimeEnv({})).not.toThrow();
  });
});

describe("refreshCookieOptions", () => {
  it("produção: httpOnly, secure, sameSite strict, path do auth e domain configurado", () => {
    const options = refreshCookieOptions(validEnv);

    expect(options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/api/v1/auth",
      domain: ".destak.com.br",
    });
  });

  it("desenvolvimento: sem secure e sem domain", () => {
    const options = refreshCookieOptions({ NODE_ENV: "development" });

    expect(options.httpOnly).toBe(true);
    expect(options.secure).toBe(false);
    expect(options.sameSite).toBe("strict");
    expect(options.path).toBe("/api/v1/auth");
    expect(options.domain).toBeUndefined();
  });

  it("nunca usa SameSite=None", () => {
    expect(refreshCookieOptions(validEnv).sameSite).not.toBe("none");
  });
});
