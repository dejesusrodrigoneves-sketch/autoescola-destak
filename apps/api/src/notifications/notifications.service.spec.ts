import { test, expect } from "vitest";
import { formatPhoneDisplay, formatCPF, formatDateBR, formatDateTimeBR, formatAddress, formatCurrency, formatInstallments } from "./notifications.service";

describe("formatPhoneDisplay", () => {
  it("formats 13-digit Brazilian number with 55 prefix", () => {
    expect(formatPhoneDisplay("5521999999999")).toBe("+55 21 99999-9999");
  });

  it("formats 12-digit Brazilian number with 55 prefix", () => {
    expect(formatPhoneDisplay("552199999999")).toBe("+55 21 9999-9999");
  });

  it("formats 11-digit Brazilian number without 55", () => {
    expect(formatPhoneDisplay("21999999999")).toBe("(21) 99999-9999");
  });

  it("formats 10-digit Brazilian number", () => {
    expect(formatPhoneDisplay("2199999999")).toBe("(21) 9999-9999");
  });

  it("returns original for unrecognized format", () => {
    expect(formatPhoneDisplay("invalid")).toBe("invalid");
  });
});

describe("formatCPF", () => {
  it("formats valid 11-digit CPF", () => {
    expect(formatCPF("12345678901")).toBe("123.456.789-01");
  });

  it("returns original for invalid length", () => {
    expect(formatCPF("123")).toBe("123");
  });
});

describe("formatDateBR", () => {
  it("formats Date object", () => {
    const date = new Date("2024-01-15T10:30:00.000Z");
    // In São Paulo timezone (UTC-3), this is 2024-01-15 07:30:00
    const result = formatDateBR(new Date("2024-01-15T10:30:00.000Z"));
    expect(result).toBe("15/01/2024");
  });

  it("formats ISO string", () => {
    expect(formatDateBR("2024-01-15")).toBe("15/01/2024");
  });

  it("returns — for null", () => {
    expect(formatDateBR(null)).toBe("—");
  });
});

describe("formatDateTimeBR", () => {
  it("formats Date object with time", () => {
    const date = new Date("2024-01-15T13:30:00.000Z");
    const result = formatDateTimeBR(new Date("2024-01-15T13:30:00.000Z"));
    // In São Paulo timezone (UTC-3), this is 2024-01-15 10:30:00
    expect(result).toContain("15/01/2024");
  });

  it("returns — for null", () => {
    expect(formatDateTimeBR(null)).toBe("—");
  });
});

describe("formatAddress", () => {
  it("formats complete address", () => {
    expect(formatAddress("Rua das Flores", "123", "Apto 45", "Copacabana", "Rio de Janeiro", "RJ", "22010-000"))
      .toBe("Rua das Flores 123 Apto 45 Copacabana Rio de Janeiro RJ 22010-000");
  });

  it("handles missing fields", () => {
    expect(formatAddress("Rua das Flores", null, null, null, "Rio de Janeiro", "RJ", "22010-000"))
      .toBe("Rua das Flores Rio de Janeiro RJ 22010-000");
  });

  it("returns — for all null", () => {
    expect(formatAddress(null, null, null, null, null, null, null)).toBe("—");
  });
});

describe("formatCurrency", () => {
  it("formats cents to BRL", () => {
    expect(formatCurrency(190000)).toBe("R$ 1.900,00");
    expect(formatCurrency(100)).toBe("R$ 1,00");
    expect(formatCurrency(1900)).toBe("R$ 19,00");
  });
});

describe("formatInstallments", () => {
  it("returns method name for single installment", () => {
    expect(formatInstallments("PIX", 1)).toBe("PIX");
    expect(formatInstallments("BOLETO", 1)).toBe("BOLETO");
    expect(formatInstallments("CREDIT_CARD", 1)).toBe("CREDIT_CARD");
  });

  it("formats installments for PIX", () => {
    expect(formatInstallments("PIX", 3)).toBe("Pix em 3x");
  });

  it("formats installments for BOLETO", () => {
    expect(formatInstallments("BOLETO", 2)).toBe("Boleto em 2x");
  });

  it("formats installments for CREDIT_CARD", () => {
    expect(formatInstallments("CREDIT_CARD", 6)).toBe("Cartão em 6x");
  });

  it("handles unknown method", () => {
    expect(formatInstallments("UNKNOWN", 2)).toBe("UNKNOWN em 2x");
  });
});
