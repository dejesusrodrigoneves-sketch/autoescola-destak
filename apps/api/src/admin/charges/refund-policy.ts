/** Regra do dono: até 7 dias, reembolso integral; depois, retenção de 10%. */
export const COOLING_OFF_DAYS = 7;
export const RETENTION_PERCENT_AFTER = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export type RefundPreview = {
  daysSincePaid: number;
  retentionPercent: number;
  retainedCents: number;
  refundableCents: number;
};

/**
 * Calcula quanto volta para o cliente.
 * Arredonda a retenção para baixo, para nunca devolver menos que o devido.
 */
export function computeRefund(
  paidAt: Date,
  amountCents: number,
  now: Date = new Date(),
): RefundPreview {
  const elapsed = now.getTime() - paidAt.getTime();
  const daysSincePaid = Math.max(0, Math.floor(elapsed / DAY_MS));

  const retentionPercent = daysSincePaid <= COOLING_OFF_DAYS ? 0 : RETENTION_PERCENT_AFTER;
  const retainedCents = Math.floor((amountCents * retentionPercent) / 100);
  const refundableCents = amountCents - retainedCents;

  return { daysSincePaid, retentionPercent, retainedCents, refundableCents };
}
