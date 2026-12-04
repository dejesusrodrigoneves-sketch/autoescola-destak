import { computeRefund } from "./refund-policy";

const DAY = 24 * 60 * 60 * 1000;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY);
}

describe("computeRefund", () => {
  it("devolve 100% dentro de 7 dias", () => {
    const preview = computeRefund(daysAgo(3), 190_000);

    expect(preview.retentionPercent).toBe(0);
    expect(preview.retainedCents).toBe(0);
    expect(preview.refundableCents).toBe(190_000);
  });

  it("devolve 100% exatamente no 7º dia", () => {
    const preview = computeRefund(daysAgo(7), 190_000);

    expect(preview.daysSincePaid).toBe(7);
    expect(preview.retentionPercent).toBe(0);
    expect(preview.refundableCents).toBe(190_000);
  });

  it("retém 10% no 8º dia", () => {
    const preview = computeRefund(daysAgo(8), 190_000);

    expect(preview.retentionPercent).toBe(10);
    expect(preview.retainedCents).toBe(19_000);
    expect(preview.refundableCents).toBe(171_000);
  });

  it("arredonda a retenção para baixo", () => {
    const preview = computeRefund(daysAgo(30), 199_999);

    expect(preview.retainedCents).toBe(19_999);
    expect(preview.refundableCents).toBe(180_000);
  });

  it("nunca devolve valor negativo", () => {
    const preview = computeRefund(daysAgo(0), 0);

    expect(preview.refundableCents).toBe(0);
  });
});
