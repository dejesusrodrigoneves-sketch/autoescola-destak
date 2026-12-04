import { refundChargeStatus, transitionCharge } from "./charge-state";

const statuses = ["PENDING", "PAID", "OVERDUE", "CANCELED", "REFUNDED"] as const;

type Status = (typeof statuses)[number];
type Expectation =
  | { action: "noop" }
  | { action: "review" }
  | { action: "apply"; status: Status };

const apply = (status: Status): Expectation => ({ action: "apply", status });
const noop: Expectation = { action: "noop" };
const review: Expectation = { action: "review" };

/** Matriz completa da spec: eventos atrasados nunca regridem dinheiro confirmado. */
const expected: Record<Status, Record<Status, Expectation>> = {
  PENDING: {
    PENDING: noop,
    PAID: apply("PAID"),
    OVERDUE: apply("OVERDUE"),
    CANCELED: apply("CANCELED"),
    REFUNDED: review,
  },
  PAID: {
    PENDING: review,
    PAID: noop,
    OVERDUE: review,
    CANCELED: review,
    REFUNDED: apply("REFUNDED"),
  },
  OVERDUE: {
    PENDING: review,
    PAID: apply("PAID"),
    OVERDUE: noop,
    CANCELED: apply("CANCELED"),
    REFUNDED: review,
  },
  CANCELED: {
    PENDING: review,
    PAID: review,
    OVERDUE: review,
    CANCELED: noop,
    REFUNDED: review,
  },
  REFUNDED: {
    PENDING: review,
    PAID: review,
    OVERDUE: review,
    CANCELED: review,
    REFUNDED: noop,
  },
};

describe("transitionCharge — matriz financeira completa", () => {
  for (const current of statuses) {
    for (const incoming of statuses) {
      it(`${current} -> ${incoming}`, () => {
        expect(transitionCharge(current, incoming)).toEqual(expected[current][incoming]);
      });
    }
  }

  it("cobre as cinco transicoes explicitamente exigidas no plano", () => {
    expect(transitionCharge("PAID", "OVERDUE")).toEqual({ action: "review" });
    expect(transitionCharge("OVERDUE", "PAID")).toEqual({ action: "apply", status: "PAID" });
    expect(transitionCharge("PAID", "PAID")).toEqual({ action: "noop" });
    expect(transitionCharge("PENDING", "REFUNDED")).toEqual({ action: "review" });
    expect(transitionCharge("REFUNDED", "PAID")).toEqual({ action: "review" });
  });
});

describe("refundChargeStatus — acúmulo de estornos DONE", () => {
  it("nada devolvido não muda o status", () => {
    expect(refundChargeStatus(0, 10000)).toBeNull();
  });

  it("retenção de 10% caracteriza estorno parcial", () => {
    expect(refundChargeStatus(9000, 10000)).toBe("PARTIALLY_REFUNDED");
  });

  it("devolução integral vira REFUNDED", () => {
    expect(refundChargeStatus(10000, 10000)).toBe("REFUNDED");
  });

  it("valor acima do cobrado também fecha como REFUNDED", () => {
    expect(refundChargeStatus(12000, 10000)).toBe("REFUNDED");
  });
});

describe("transitionCharge — ciclo de estorno parcial", () => {
  it("PAID aceita PARTIALLY_REFUNDED", () => {
    expect(transitionCharge("PAID", "PARTIALLY_REFUNDED")).toEqual({
      action: "apply",
      status: "PARTIALLY_REFUNDED",
    });
  });

  it("PARTIALLY_REFUNDED completa para REFUNDED", () => {
    expect(transitionCharge("PARTIALLY_REFUNDED", "REFUNDED")).toEqual({
      action: "apply",
      status: "REFUNDED",
    });
  });

  it("PARTIALLY_REFUNDED não regride nem exige conciliação ao repetir PAID", () => {
    expect(transitionCharge("PARTIALLY_REFUNDED", "PAID")).toEqual({ action: "noop" });
  });

  it("PARTIALLY_REFUNDED repetido é noop", () => {
    expect(transitionCharge("PARTIALLY_REFUNDED", "PARTIALLY_REFUNDED")).toEqual({
      action: "noop",
    });
  });

  it("PENDING não vira estorno parcial", () => {
    expect(transitionCharge("PENDING", "PARTIALLY_REFUNDED")).toEqual({ action: "review" });
  });
});
