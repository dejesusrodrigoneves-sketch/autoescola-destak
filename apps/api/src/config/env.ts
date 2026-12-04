import type { CookieOptions } from "express";
import { validateProductionEnv } from "./production-env";

/**
 * Validacao completa do ambiente (Pacote B): reaproveita as regras financeiras
 * de producao e acrescenta dominio de cookie e WhatsApp/Evolution.
 */
export function validateRuntimeEnv(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== "production") return;

  validateProductionEnv(env);

  const cookieDomain = env.COOKIE_DOMAIN?.trim();
  if (!cookieDomain) {
    throw new Error("Configuração de produção insegura: COOKIE_DOMAIN ausente");
  }

  const suffix = cookieDomain.replace(/^\./, "");
  for (const key of ["APP_PUBLIC_URL", "API_PUBLIC_URL"] as const) {
    const host = new URL(env[key]!).host;
    if (!host.endsWith(suffix)) {
      throw new Error(
        `Configuração de produção insegura: ${key} (${host}) fora de COOKIE_DOMAIN (${cookieDomain})`,
      );
    }
  }

  // WhatsApp desabilitado e uma decisao explicita; nunca ausencia silenciosa.
  const whatsappDisabled = env.WHATSAPP_ENABLED === "false";
  if (!whatsappDisabled) {
    for (const key of ["EVOLUTION_BASE_URL", "EVOLUTION_API_KEY", "EVOLUTION_INSTANCE"] as const) {
      if (!env[key]) {
        throw new Error(
          `Configuração de produção insegura: ${key} ausente (ou defina WHATSAPP_ENABLED=false)`,
        );
      }
    }
  }
}

/** Opcoes centrais do cookie de refresh. Nunca SameSite=None. */
export function refreshCookieOptions(env: NodeJS.ProcessEnv): CookieOptions {
  const domain = env.COOKIE_DOMAIN?.trim();

  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/v1/auth",
    ...(domain ? { domain } : {}),
  };
}
