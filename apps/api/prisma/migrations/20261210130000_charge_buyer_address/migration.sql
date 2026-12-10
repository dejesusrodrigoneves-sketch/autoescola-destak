-- Dados do comprador coletados no checkout publico (usados no aviso de WhatsApp).
-- Totalmente aditiva: todas as colunas sao NULL para cobrancas ja existentes.
ALTER TABLE "Charge" ADD COLUMN "buyerBirthDate" TIMESTAMP(3);
ALTER TABLE "Charge" ADD COLUMN "buyerAddress" TEXT;
ALTER TABLE "Charge" ADD COLUMN "buyerAddressNumber" TEXT;
ALTER TABLE "Charge" ADD COLUMN "buyerAddressComplement" TEXT;
ALTER TABLE "Charge" ADD COLUMN "buyerProvince" TEXT;
ALTER TABLE "Charge" ADD COLUMN "buyerPostalCode" TEXT;
ALTER TABLE "Charge" ADD COLUMN "buyerCity" TEXT;
ALTER TABLE "Charge" ADD COLUMN "buyerState" TEXT;
