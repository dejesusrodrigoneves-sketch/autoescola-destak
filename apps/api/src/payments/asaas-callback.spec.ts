/**
 * Governança do callback da fatura hospedada (plano 2026-12-14 — Tasks 1 e 2).
 * Contrato de resolveAsaasCallbackUrl: decisão no CheckoutService, nunca no
 * AsaasClient; comparação por hostname normalizado; env ausente/divergente ou
 * URL inválida desligam o callback sem jamais quebrar o pagamento.
 */
import { resolveAsaasCallbackUrl } from "./asaas-callback";

const BASE_ENV = {
  APP_PUBLIC_URL: "https://app.destak.com.br",
  ASAAS_CALLBACK_DOMAIN: "app.destak.com.br",
} as NodeJS.ProcessEnv;

describe("resolveAsaasCallbackUrl — governança do callback", () => {
  it("sem ASAAS_CALLBACK_DOMAIN: callback desligado", () => {
    expect(
      resolveAsaasCallbackUrl(
        { APP_PUBLIC_URL: "https://app.destak.com.br" } as NodeJS.ProcessEnv,
        "tok-1",
        "CREDIT_CARD",
      ),
    ).toEqual({ url: null, reason: null });
  });

  it("CREDIT_CARD com domínio igual ao hostname: monta a URL de retorno", () => {
    expect(resolveAsaasCallbackUrl(BASE_ENV, "tok-1", "CREDIT_CARD")).toEqual({
      url: "https://app.destak.com.br/pagamento/tok-1",
      reason: null,
    });
  });

  it("comparação de hostname ignora caixa, porta, barra final e ponto final", () => {
    const result = resolveAsaasCallbackUrl(
      {
        APP_PUBLIC_URL: "https://APP.DESTAK.COM.br:8443/",
        ASAAS_CALLBACK_DOMAIN: "app.destak.com.br.",
      } as NodeJS.ProcessEnv,
      "tok-1",
      "CREDIT_CARD",
    );
    expect(result.url).toBe("https://APP.DESTAK.COM.br:8443/pagamento/tok-1");
  });

  it("domínio divergente do hostname: desligado com reason", () => {
    expect(
      resolveAsaasCallbackUrl(
        { ...BASE_ENV, ASAAS_CALLBACK_DOMAIN: "outro.host.com" } as NodeJS.ProcessEnv,
        "tok-1",
        "CREDIT_CARD",
      ),
    ).toEqual({ url: null, reason: "divergente" });
  });

  it("APP_PUBLIC_URL inválida ou ausente: desligado com reason, nunca lança", () => {
    expect(
      resolveAsaasCallbackUrl(
        { ...BASE_ENV, APP_PUBLIC_URL: "não-é-url" } as NodeJS.ProcessEnv,
        "tok-1",
        "CREDIT_CARD",
      ),
    ).toEqual({ url: null, reason: "url-invalida" });
    expect(
      resolveAsaasCallbackUrl(
        { ASAAS_CALLBACK_DOMAIN: "app.destak.com.br" } as NodeJS.ProcessEnv,
        "tok-1",
        "CREDIT_CARD",
      ),
    ).toEqual({ url: null, reason: "url-invalida" });
  });

  it("PIX e BOLETO não enviam callback (decisão da Task 0)", () => {
    expect(resolveAsaasCallbackUrl(BASE_ENV, "tok-1", "PIX").url).toBeNull();
    expect(resolveAsaasCallbackUrl(BASE_ENV, "tok-1", "BOLETO").url).toBeNull();
  });
});
