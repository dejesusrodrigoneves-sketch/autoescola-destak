-- LGPD: exclusao/anonimizacao de aluno (art. 16, II — retencao fiscal de 5 anos).
-- Aplicar com: prisma migrate deploy

ALTER TABLE "Student" ADD COLUMN "deletedAt" TIMESTAMP(3);
