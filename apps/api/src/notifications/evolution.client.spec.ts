import { normalizePhoneBR } from "./evolution.client";

describe("normalizePhoneBR", () => {
  it("prefixes 55 when 10-11 digits", () => {
    expect(normalizePhoneBR("(11) 91234-5678")).toBe("5511912345678");
    expect(normalizePhoneBR("11912345678")).toBe("5511912345678");
    expect(normalizePhoneBR("1132224455")).toBe("551132224455");
  });

  it("keeps 55 already present", () => {
    expect(normalizePhoneBR("5511912345678")).toBe("5511912345678");
    expect(normalizePhoneBR("+55 11 91234-5678")).toBe("5511912345678");
  });

  it("rejects invalid", () => {
    expect(normalizePhoneBR("123")).toBeNull();
    expect(normalizePhoneBR("")).toBeNull();
    expect(normalizePhoneBR("551234")).toBeNull();
  });
});
