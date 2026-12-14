-- Endereço do aluno (checkout/matricula) e prova de consentimento de WhatsApp na
-- cobrança. Totalmente aditiva: todas as colunas sao NULL para registros existentes.
ALTER TABLE "Student" ADD COLUMN "address" TEXT;
ALTER TABLE "Student" ADD COLUMN "addressNumber" TEXT;
ALTER TABLE "Student" ADD COLUMN "addressComplement" TEXT;
ALTER TABLE "Student" ADD COLUMN "province" TEXT;
ALTER TABLE "Student" ADD COLUMN "city" TEXT;
ALTER TABLE "Student" ADD COLUMN "state" TEXT;
ALTER TABLE "Student" ADD COLUMN "postalCode" TEXT;
ALTER TABLE "Charge" ADD COLUMN "consentWhatsapp" BOOLEAN;
ALTER TABLE "Charge" ADD COLUMN "consentWhatsappAt" TIMESTAMP(3);
