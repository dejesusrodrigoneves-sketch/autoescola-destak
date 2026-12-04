import { validate } from "class-validator";
import { CreatePlanDto } from "./plans.dto";

function makeDto(partial: Partial<CreatePlanDto>): CreatePlanDto {
  return Object.assign(new CreatePlanDto(), {
    name: "Plano B",
    category: "B",
    priceCents: 190000,
    maxInstallments: 12,
    includes: ["Aulas práticas"],
    ...partial,
  });
}

describe("CreatePlanDto — categoria de 1 caractere (A/B)", () => {
  it("aceita categoria 'B'", async () => {
    const errors = await validate(makeDto({ category: "B" }));
    expect(errors).toHaveLength(0);
  });

  it("aceita categoria 'A'", async () => {
    const errors = await validate(makeDto({ category: "A" }));
    expect(errors).toHaveLength(0);
  });

  it("rejeita categoria vazia", async () => {
    const errors = await validate(makeDto({ category: "" }));
    expect(errors.length).toBeGreaterThan(0);
  });

  it("rejeita valor zero com mensagem clara", async () => {
    const errors = await validate(makeDto({ priceCents: 0 }));
    const priceError = errors.find((e) => e.property === "priceCents");
    expect(priceError?.constraints?.min).toBe("O valor precisa ser maior que zero");
  });
});
