-- Lease do worker de retry: aquisicao atomica entre worker e entrega. Aditiva.
ALTER TABLE "WebhookEvent" ADD COLUMN "processingAt" TIMESTAMP(3);
