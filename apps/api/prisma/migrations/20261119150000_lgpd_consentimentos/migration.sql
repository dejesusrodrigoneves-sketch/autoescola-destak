-- Q-25 / LGPD: prova de consentement, menor de idade e aceite de termos no checkout.
-- Aplicar com: prisma migrate deploy

ALTER TABLE "Student" ADD COLUMN "consentWhatsappAt" TIMESTAMP(3);
ALTER TABLE "Student" ADD COLUMN "birthDate" TIMESTAMP(3);
ALTER TABLE "Student" ADD COLUMN "guardianName" TEXT;
ALTER TABLE "Student" ADD COLUMN "guardianCpf" TEXT;
ALTER TABLE "Student" ADD COLUMN "guardianConsentAt" TIMESTAMP(3);

ALTER TABLE "CarouselItem" ADD COLUMN "consentImageAt" TIMESTAMP(3);

ALTER TABLE "Charge" ADD COLUMN "termsVersion" TEXT;
ALTER TABLE "Charge" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "Charge" ADD COLUMN "termsAcceptedIp" TEXT;
