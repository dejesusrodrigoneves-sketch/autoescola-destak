/**
 * Validacao fail-fast do ambiente de producao (spec 2026-11-28, Pacote 2).
 *
 * Roda ANTES do Nest subir. Homologacao sem cobranca e permitida: a API key do
 * Asaas pode faltar, mas se existir precisa ser de producao. Sandbox nunca.
 */

const JWT_FALLBACKS = new Set(["dev-only-insecure-secret", "secret", "changeme"]);
const ASAAS_PRODUCTION_URL = "https://api.asaas.com";

function isLocalhost(value: string): boolean {
  return /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?([/?]|$)/i.test(value.trim());
}

function isHttpsPublic(value: string | undefined): boolean {
  return Boolean(value) && value!.startsWith("https://") && !isLocalhost(value!);
}

export function validateProductionEnv(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== "production") return;

  const problems: string[] = [];
  const jwt = env.JWT_SECRET ?? "";

  if (jwt.length < 32 || JWT_FALLBACKS.has(jwt)) {
    problems.push("JWT_SECRET ausente, curto (minimo 32) ou fallback de desenvolvimento");
  }

  if (!env.DATABASE_URL) problems.push("DATABASE_URL ausente");
  if (!env.DIRECT_URL) problems.push("DIRECT_URL ausente");

  if (!isHttpsPublic(env.APP_PUBLIC_URL)) {
    problems.push("APP_PUBLIC_URL precisa ser HTTPS publico (sem HTTP/localhost)");
  }
  if (!isHttpsPublic(env.API_PUBLIC_URL)) {
    problems.push("API_PUBLIC_URL precisa ser HTTPS publico (sem HTTP/localhost)");
  }

  const origins = (env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0 || origins.some((origin) => !isHttpsPublic(origin))) {
    problems.push("CORS_ORIGINS precisa listar origens HTTPS publicas, sem localhost");
  }

  // Sem ASAAS_BASE_URL o cliente cai no sandbox por padrao: proibido em producao.
  const baseUrl = env.ASAAS_BASE_URL;
  if (baseUrl !== undefined && baseUrl.replace(/\/$/, "") !== ASAAS_PRODUCTION_URL) {
    problems.push("ASAAS_BASE_URL precisa ser https://api.asaas.com (sem /v3 e sem sandbox)");
  }
  if (env.ASAAS_API_KEY && baseUrl === undefined) {
    problems.push("ASAAS_BASE_URL obrigatoria quando ASAAS_API_KEY existe (padrao e sandbox)");
  }

  const apiKey = env.ASAAS_API_KEY;
  if (apiKey && !apiKey.startsWith("$aact_prod_")) {
    problems.push("ASAAS_API_KEY precisa ser de producao ($aact_prod_...), nunca $aact_hmlg_");
  }

  const webhookToken = env.ASAAS_WEBHOOK_TOKEN ?? "";
  if (
    webhookToken.length < 32 ||
    webhookToken.length > 255 ||
    /\s/.test(webhookToken)
  ) {
    problems.push("ASAAS_WEBHOOK_TOKEN precisa ter 32-255 caracteres, sem espacos");
  }

  if (problems.length > 0) {
    throw new Error(`Configuração de produção insegura:\n- ${problems.join("\n- ")}`);
  }
}
