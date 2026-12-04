-- Chargeback e risco operacional, separado do status financeiro. Aditiva.
ALTER TABLE "Charge" ADD COLUMN "chargebackStatus" TEXT;
ALTER TABLE "Charge" ADD COLUMN "chargebackReason" TEXT;
