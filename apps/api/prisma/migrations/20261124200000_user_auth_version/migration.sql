-- Versionamento de sessao: troca/reset de senha invalida tokens antigos. Aditiva.
ALTER TABLE "User" ADD COLUMN "authVersion" INTEGER NOT NULL DEFAULT 0;
