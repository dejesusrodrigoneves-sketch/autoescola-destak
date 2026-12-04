import type { ChargeStatus } from "@prisma/client";

export type ChargeTransition =
  | { action: "apply"; status: ChargeStatus }
  | { action: "noop" }
  | { action: "review" };

/**
 * Transicoes automaticas aceitas. Igualdade e sempre idempotente (noop);
 * qualquer caminho fora desta lista exige conciliacao, nunca escrita automatica.
 */
const ALLOWED: Readonly<Partial<Record<ChargeStatus, readonly ChargeStatus[]>>> = {
  PENDING: ["PAID", "OVERDUE", "CANCELED"],
  OVERDUE: ["PAID", "CANCELED"],
  PAID: ["REFUNDED", "PARTIALLY_REFUNDED"],
  PARTIALLY_REFUNDED: ["REFUNDED"],
};

/**
 * Status da cobranca a partir do total ja devolvido (somente itens DONE).
 * Retencao parcial nunca e tratada como estorno integral.
 */
export function refundChargeStatus(
  totalRefundedCents: number,
  amountCents: number,
): "PARTIALLY_REFUNDED" | "REFUNDED" | null {
  if (totalRefundedCents <= 0) return null;
  return totalRefundedCents >= amountCents ? "REFUNDED" : "PARTIALLY_REFUNDED";
}

export function transitionCharge(
  current: ChargeStatus,
  incoming: ChargeStatus,
): ChargeTransition {
  if (current === incoming) return { action: "noop" };

  // Recebimento repetido depois de estorno parcial nao regride nem vira revisao.
  if (current === "PARTIALLY_REFUNDED" && incoming === "PAID") return { action: "noop" };

  if (ALLOWED[current]?.includes(incoming)) {
    return { action: "apply", status: incoming };
  }

  return { action: "review" };
}
