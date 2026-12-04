-- Integridade financeira: retry de webhook, deduplicacao da outbox e idempotencia do checkout.
-- Migration aditiva; aplicar primeiro em desenvolvimento com `prisma migrate deploy`.

ALTER TABLE "WebhookEvent"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "nextRetryAt" TIMESTAMP(3);

ALTER TABLE "NotificationLog"
  ADD COLUMN "dedupeKey" TEXT,
  ADD COLUMN "sendingAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "NotificationLog_dedupeKey_key" ON "NotificationLog"("dedupeKey");

ALTER TABLE "Charge"
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "gatewayState" TEXT NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN "gatewayError" TEXT;

CREATE UNIQUE INDEX "Charge_idempotencyKey_key" ON "Charge"("idempotencyKey");
