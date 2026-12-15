/**
 * Governança do callback da fatura hospedada (plano 2026-12-14 — Task 2).
 *
 * A decisão de enviar ou não o callback é do CheckoutService (via este
 * helper puro) — o AsaasClient apenas monta o objeto quando recebe um valor.
 *
 * Regras:
 *  - callback só para CREDIT_CARD (decisão da Task 0: PIX é pago no app do
 *    banco com o payload exibido na nossa página; BOLETO abre a fatura por
 *    link — o redirect só beneficia o fluxo hospedado do cartão);
 *  - env `ASA_CALLBACK...` — ver ASAAS_CALLBACK_DOMAIN — ausente: desligado;
 *  - comparação por hostname normalizado (sem protocolo/porta, lowercase,
 *    sem barra final e sem ponto final);
 *  - env divergente do hostname de APP_PUBLIC_URL: desligado + reason
 *    (o serviço loga warning);
 *  - APP_PUBLIC_URL inválida/ausente: desligado + reason; o pagamento
 *    NUNCA falha só por causa do callback.
 */
export type CallbackDecision = { url: string | null; reason: string | null };

type ChargeMethod = "PIX" | "BOLETO" | "CREDIT_CARD";

export function resolveAsaasCallbackUrl(
  env: NodeJS.ProcessEnv,
  publicToken: string,
  method: ChargeMethod,
): CallbackDecision {
  if (method !== "CREDIT_CARD") return { url: null, reason: null };

  const domain = (env.ASAAS_CALLBACK_DOMAIN ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!domain) return { url: null, reason: null };

  const rawBase = (env.APP_PUBLIC_URL ?? "").trim();
  if (!rawBase) return { url: null, reason: "url-invalida" };

  let parsed: URL;
  try {
    parsed = new URL(rawBase);
  } catch {
    return { url: null, reason: "url-invalida" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (hostname !== domain) return { url: null, reason: "divergente" };

  const base = rawBase.replace(/\/+$/, "");
  return { url: `${base}/pagamento/${publicToken}`, reason: null };
}
