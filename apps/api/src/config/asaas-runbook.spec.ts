import { readFileSync } from "node:fs";
import { join } from "node:path";

const runbookPath = join(__dirname, "..", "..", "..", "..", "docs", "ops", "asaas-production.md");
const runbook = readFileSync(runbookPath, "utf8");

describe("runbook de produção Asaas — completude operacional", () => {
  it("tem webhook exato, envio sequencial e regra de token", () => {
    expect(runbook).toContain("https://api.destak.com.br/api/v1/webhooks/asaas");
    expect(runbook).toContain("SEQUENTIALLY");
    expect(runbook).toMatch(/32[–-]255|32 a 255/);
  });

  it.each([
    "PAYMENT_RECEIVED",
    "PAYMENT_CONFIRMED",
    "PAYMENT_OVERDUE",
    "PAYMENT_DELETED",
    "PAYMENT_BANK_SLIP_CANCELLED",
    "PAYMENT_REFUND_IN_PROGRESS",
    "PAYMENT_REFUNDED",
    "PAYMENT_PARTIALLY_REFUNDED",
    "PAYMENT_REFUND_DENIED",
    "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
    "PAYMENT_CHARGEBACK_REQUESTED",
    "PAYMENT_CHARGEBACK_DISPUTE",
    "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
  ])("cobre o evento %s", (event) => {
    expect(runbook).toContain(event);
  });

  it.each(["52.67.12.206", "18.230.8.159", "54.94.136.112", "54.94.183.101"])(
    "documenta o IP oficial %s",
    (ip) => {
      expect(runbook).toContain(ip);
    },
  );

  it("exige domínio comercial cadastrado e caminho de logs", () => {
    expect(runbook).toContain("Configurações da conta");
    expect(runbook).toContain("Integrações → Logs de Webhooks");
  });

  it("separa homologação sem cobrança da operação real controlada", () => {
    expect(runbook).toMatch(/sem `?ASAAS_API_KEY`?/);
    expect(runbook).toMatch(/[Pp]ix controlado/);
    expect(runbook).toContain("/health");
  });

  it("rollback remove somente a API key, preservando webhook e histórico", () => {
    expect(runbook).toMatch(/[Rr]ollback/);
    expect(runbook).toMatch(/remover (a variável )?`?ASAAS_API_KEY`?/);
  });

  it("tem campos de evidência por validação", () => {
    for (const field of ["Data", "Executor", "externalReference", "HTTP", "Notificações"]) {
      expect(runbook).toContain(field);
    }
  });

  it("não contém credencial real do Asaas nem da Evolution", () => {
    expect(runbook).not.toMatch(/\$aact_(prod|hmlg)_[A-Za-z0-9]/);
    expect(runbook).not.toMatch(/EVOLUTION_API_KEY=\S+/);
  });

  it("documenta o callback da fatura hospedada e a env opcional (plano 2026-12-14)", () => {
    expect(runbook).toContain("Não há nenhum domínio configurado");
    expect(runbook).toContain("ASAAS_CALLBACK_DOMAIN");
    expect(runbook).toContain("Minha Conta");
  });

  it("orienta a triagem de charges em RECONCILE com correlação por externalReference", () => {
    expect(runbook).toContain("RECONCILE");
    expect(runbook).toContain("Nunca criar nova cobrança");
  });
});
