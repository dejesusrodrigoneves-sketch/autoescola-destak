/**
 * Classificação e mensagens seguras para falhas do gateway Asaas
 * (plano 2026-12-14 — Task 2).
 *
 * Fonte primária: `code` estruturado retornado pelo Asaas. Fallback: a
 * descrição em pt-BR. A constante `ASAAS_DOMAIN_ERROR_CODE` é preenchida
 * após a captura do erro real em sandbox (Task 0, passo 1) — `null`
 * significa "código ainda não confirmado, use a descrição".
 */
import { AsaasError } from "./asaas.client";

export const MIN_CHARGE_CENTS = 500;

export const MIN_CHARGE_MESSAGE =
  "Este plano está com valor abaixo do mínimo aceito pelo gateway de pagamento (R$ 5,00). Fale com a autoescola para ajustar o plano.";

export const PAYMENT_START_UNAVAILABLE_MESSAGE =
  "Não foi possível iniciar o pagamento agora. Tente novamente em instantes; se persistir, fale com a autoescola.";

export const ASAAS_DOMAIN_ERROR_CODE: string | null = null;

function asAsaasError(error: unknown): AsaasError | null {
  return error instanceof AsaasError ? error : null;
}

/** 400 de domínio/callback não configurado na conta Asaas. */
export function isAsaasCallbackDomainError(error: unknown): boolean {
  const asaas = asAsaasError(error);
  if (!asaas || asaas.status !== 400) return false;
  if (ASAAS_DOMAIN_ERROR_CODE && asaas.code === ASAAS_DOMAIN_ERROR_CODE) return true;
  return asaas.description.includes("domínio configurado");
}

/** 400 específico de valor abaixo do mínimo (defesa em profundidade). */
export function isAsaasMinValueError(error: unknown): boolean {
  const asaas = asAsaasError(error);
  if (!asaas || asaas.status !== 400) return false;
  return asaas.description.includes("não pode ser menor que R$ 5,00");
}
