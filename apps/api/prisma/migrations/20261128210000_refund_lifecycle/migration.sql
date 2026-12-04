-- Ciclo de estornos: parcial distinto de integral, multiplos itens por cobranca.
-- Aditiva: nenhum historico e apagado.

ALTER TYPE "ChargeStatus" ADD VALUE 'PARTIALLY_REFUNDED';

-- Uma cobranca pode ter varios estornos parciais.
DROP INDEX IF EXISTS "Refund_chargeId_key";

-- Idempotencia passa a ser pelo id do estorno no gateway (nulos permitidos).
CREATE UNIQUE INDEX "Refund_asaasRefundId_key" ON "Refund"("asaasRefundId");
