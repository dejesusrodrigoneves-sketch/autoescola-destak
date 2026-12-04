-- Adiciona o valor IMAGE ao enum ContentType (blocos de midia: logo, hero).
-- Aplicar com: prisma migrate deploy

ALTER TYPE "ContentType" ADD VALUE IF NOT EXISTS 'IMAGE';
