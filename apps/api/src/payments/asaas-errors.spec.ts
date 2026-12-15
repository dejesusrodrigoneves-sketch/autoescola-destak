/**
 * Classificação de erros do Asaas (plano 2026-12-14 — Tasks 1 e 2).
 * O `code` estruturado é a fonte primária; a descrição é fallback.
 * A constante do código de domínio é preenchida após a captura em sandbox
 * (Task 0, passo 1) — os specs de descrição independem disso.
 */
import { AsaasError } from "./asaas.client";
import {
  isAsaasCallbackDomainError,
  isAsaasMinValueError,
  MIN_CHARGE_CENTS,
} from "./asaas-errors";

const DOMAIN_DESCRIPTION =
  "Não há nenhum domínio configurado em sua conta. Cadastre um site em Minha Conta na aba Informações.";
const MIN_DESCRIPTION =
  "O valor da cobrança (R$ 0,01) menos o valor do desconto (R$ 0,00) não pode ser menor que R$ 5,00.";

describe("asaas-errors — classificação de erros do gateway", () => {
  it("AsaasError expõe o code estruturado do corpo", () => {
    const withCode = new AsaasError(400, "x", {
      errors: [{ code: "invalid_action", description: "x" }],
    });
    expect(withCode.code).toBe("invalid_action");
    expect(new AsaasError(400, "x", null).code).toBeNull();
    expect(new AsaasError(400, "x", { errors: [{ description: "y" }] }).code).toBeNull();
  });

  it("isAsaasCallbackDomainError: verdadeiro por descrição, com ou sem code", () => {
    expect(isAsaasCallbackDomainError(new AsaasError(400, DOMAIN_DESCRIPTION, null))).toBe(true);
    expect(
      isAsaasCallbackDomainError(
        new AsaasError(400, DOMAIN_DESCRIPTION, {
          errors: [{ code: "algum_codigo", description: DOMAIN_DESCRIPTION }],
        }),
      ),
    ).toBe(true);
  });

  it("isAsaasCallbackDomainError: falso fora do 400 de domínio", () => {
    expect(isAsaasCallbackDomainError(new AsaasError(500, DOMAIN_DESCRIPTION, null))).toBe(false);
    expect(isAsaasCallbackDomainError(new AsaasError(400, "Campo customer inválido", null))).toBe(
      false,
    );
    expect(isAsaasCallbackDomainError(new Error("domínio configurado"))).toBe(false);
  });

  it("isAsaasMinValueError: verdadeiro para o erro de mínimo e falso caso contrário", () => {
    expect(isAsaasMinValueError(new AsaasError(400, MIN_DESCRIPTION, null))).toBe(true);
    expect(isAsaasMinValueError(new AsaasError(500, MIN_DESCRIPTION, null))).toBe(false);
    expect(isAsaasMinValueError(new AsaasError(400, DOMAIN_DESCRIPTION, null))).toBe(false);
    expect(isAsaasMinValueError(new Error("qualquer"))).toBe(false);
  });

  it("MIN_CHARGE_CENTS é 500", () => {
    expect(MIN_CHARGE_CENTS).toBe(500);
  });
});
