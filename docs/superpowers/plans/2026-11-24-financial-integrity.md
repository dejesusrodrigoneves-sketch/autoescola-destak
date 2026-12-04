# Financial Integrity and Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Garantir que pagamentos, webhooks, estornos e avisos sejam duráveis, retomáveis e não dupliquem efeitos.

**Architecture:** Uma máquina de estados pura controla as transições; banco e outbox participam da mesma transação. Checkout e notificações usam chaves de idempotência e workers adquirem mensagens atomicamente.

**Tech Stack:** NestJS 11, Prisma 6/PostgreSQL, Asaas, Jest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-24-production-readiness-design.md` (Pacote A).

## Global Constraints

- Não enviar dados de cartão à API; `invoiceUrl` continua obrigatório.
- Nenhum teste usa Asaas/Evolution real ou credenciais reais.
- `ChargeStatus` representa dinheiro; `gatewayState` representa integração, sem misturar os dois.
- Toda migration é aditiva e aplicada primeiro em desenvolvimento.
- O responsável executa comandos e commits; erros são analisados antes de prosseguir.

## Review Focus

- Webhook duplicado após falha intermediária deve reprocessar, não morrer como duplicata (Task 2, Step 1).
- `PAID → OVERDUE` e `PAID → CANCELED` devem ser ignorados e sinalizados para conciliação (Task 1, Step 1).
- Dois workers não podem enviar a mesma mensagem; `SENDING` abandonado deve expirar (Task 3, Step 1).
- Timeout após criar pagamento no Asaas deve reconciliar por `externalReference`, não criar outro (Task 4, Step 1).
- Payload malformado e estorno com resposta incerta devem falhar sem afirmar sucesso (Tasks 2 e 5, Step 1).

---

### Task 1: Financial state machine and additive schema

**Files:**
- Create: `apps/api/src/payments/charge-state.ts`
- Create: `apps/api/src/payments/charge-state.spec.ts`
- Create: `apps/api/prisma/migrations/20261124190000_financial_integrity/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`

**Interfaces:**
- Produces: `transitionCharge(current: ChargeStatus, incoming: ChargeStatus): { action: "apply" | "noop" | "review"; status?: ChargeStatus }`.
- Produces schema fields: `WebhookEvent.attempts/lastError/nextRetryAt`, `NotificationLog.dedupeKey/sendingAt`, `Charge.idempotencyKey/gatewayState/gatewayError`.

- [ ] **Step 1: Write failing transition tests**

Cover every row of the spec matrix. Required assertions:

```ts
expect(transitionCharge("PAID", "OVERDUE")).toEqual({ action: "review" });
expect(transitionCharge("OVERDUE", "PAID")).toEqual({ action: "apply", status: "PAID" });
expect(transitionCharge("PAID", "PAID")).toEqual({ action: "noop" });
expect(transitionCharge("PENDING", "REFUNDED")).toEqual({ action: "review" });
expect(transitionCharge("REFUNDED", "PAID")).toEqual({ action: "review" });
```

Also test all allowed `PENDING` transitions and `CANCELED` idempotency.

- [ ] **Step 2: Verify the tests fail**

Run: `pnpm --filter @destak/api test -- charge-state.spec.ts`  
Expected: FAIL because `charge-state.ts` does not exist.

- [ ] **Step 3: Implement the pure state machine and migration**

Implement only the matrix in the spec; no database access in `charge-state.ts`. Add optional additive fields with these exact defaults/uniqueness:

- `WebhookEvent.attempts Int @default(0)`, `lastError String?`, `nextRetryAt DateTime?`.
- `NotificationLog.dedupeKey String? @unique`, `sendingAt DateTime?`.
- `Charge.idempotencyKey String? @unique`, `gatewayState String @default("NOT_STARTED")`, `gatewayError String?`.

- [ ] **Step 4: Validate transition tests and migration syntax**

Run: `pnpm --filter @destak/api test -- charge-state.spec.ts`  
Expected: PASS.  
Run in `apps/api`: `pnpm exec prisma validate`  
Expected: valid schema.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments/charge-state.ts apps/api/src/payments/charge-state.spec.ts apps/api/prisma/schema.prisma apps/api/prisma/migrations/20261124190000_financial_integrity/migration.sql
git commit -m "feat(api): add financial state machine and integrity fields"
```

### Task 2: Durable, transactional webhook processing

**Files:**
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/api/src/payments/webhook.controller.ts`
- Modify: `apps/api/src/payments/webhook.service.spec.ts`
- Modify: `apps/api/src/notifications/notifications.service.ts`

**Interfaces:**
- Consumes: `transitionCharge()` and Task 1 schema.
- Produces: `NotificationsService.enqueuePaymentConfirmed(charge: PaymentConfirmedCharge, tx?: Prisma.TransactionClient): Promise<void>`.
- Produces: `WebhookService.handle(body: unknown): Promise<{ received: true; duplicate?: boolean; review?: boolean }>`.

- [ ] **Step 1: Add failing webhook regressions**

Use mocked Prisma transactions and assert:

```ts
await expect(service.handle(validBody)).rejects.toThrow(ServiceUnavailableException); // db null
await service.handle(validBody); // first PAID
await service.handle(validBody); // final duplicate: process not called again
await service.handle(validBody); // after previous process error: retries
```

Also test malformed non-object body → `BadRequestException`; `PAID → OVERDUE` leaves charge untouched; two different PAID event IDs create only one outbox item with `dedupeKey="payment-confirmed:charge-1"`; `processPending` is never called.

- [ ] **Step 2: Verify the new tests fail**

Run: `pnpm --filter @destak/api test -- webhook.service.spec.ts`  
Expected: FAIL on DB `200`, retry after error, transition guard and transactional outbox.

- [ ] **Step 3: Implement durable processing**

Validate that the body is an object. Throw `ServiceUnavailableException` without a database. On duplicate, read the stored event: final states return `duplicate:true`; `RECEIVED`/`FAILED` continue processing. On processing error, increment attempts, store a sanitized `lastError`, set `nextRetryAt=now+1min` and rethrow.

For an allowed first `PAID`, update charge + event + `enqueuePaymentConfirmed(charge, tx)` in one `$transaction`. `enqueuePaymentConfirmed` uses `dedupeKey` and treats P2002 as an existing notification. `review` marks the event `UNMATCHED`, leaves charge unchanged and returns `review:true`. Never call `processPending()` here.

- [ ] **Step 4: Run webhook and notification unit tests**

Run: `pnpm --filter @destak/api test -- webhook.service.spec.ts notifications`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments/webhook.service.ts apps/api/src/payments/webhook.controller.ts apps/api/src/payments/webhook.service.spec.ts apps/api/src/notifications/notifications.service.ts
git commit -m "fix(api): make payment webhooks durable and transactional"
```

### Task 3: Atomic notification claiming and stale lease recovery

**Files:**
- Modify: `apps/api/src/notifications/notifications.service.ts`
- Create: `apps/api/src/notifications/notifications.queue.spec.ts`
- Modify: `apps/api/src/notifications/notifications.controller.ts`

**Interfaces:**
- Produces: `NotificationsService.processPending(now?: Date): Promise<number>`.
- Produces lease rule: `SENDING` older than 2 minutes is claimable again.

- [ ] **Step 1: Write failing queue concurrency tests**

Simulate two calls racing for the same row. Only the worker whose conditional `updateMany` returns `count=1` may call `sendText`. Assert a fresh `SENDING` row is not reclaimed, a 3-minute-old row is reclaimed, and production with missing Evolution config throws instead of marking `SENT`.

- [ ] **Step 2: Verify queue tests fail**

Run: `pnpm --filter @destak/api test -- notifications.queue.spec.ts`  
Expected: FAIL on exclusive claim, lease and production simulation.

- [ ] **Step 3: Implement claim-before-send**

Select candidates (`QUEUED`/due `FAILED`/stale `SENDING`, attempts <5). For each, conditionally update matching ID and previous state/attempts to `SENDING` and `sendingAt=now`; skip when count is zero. On success clear `sendingAt`; on failure clear it and apply existing backoff. Keep simulated sends development/test-only and label them `SIMULATED` in `error`, never in production logs with destination/body.

- [ ] **Step 4: Run all notification tests**

Run: `pnpm --filter @destak/api test -- notifications`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/notifications/notifications.service.ts apps/api/src/notifications/notifications.queue.spec.ts apps/api/src/notifications/notifications.controller.ts
git commit -m "fix(api): claim WhatsApp outbox items atomically"
```

### Task 4: Idempotent and reconcilable checkout

**Files:**
- Modify: `apps/api/src/payments/checkout.service.ts`
- Modify: `apps/api/src/payments/checkout.controller.ts`
- Modify: `apps/api/src/payments/asaas.client.ts`
- Create: `apps/api/src/payments/checkout.idempotency.spec.ts`
- Modify: `apps/web/src/routes/Checkout.tsx`
- Modify: `apps/web/src/routes/Checkout.test.tsx`

**Interfaces:**
- API accepts `idempotencyKey: string` (UUID) in `POST /public/checkout`.
- Produces: `AsaasClient.findPaymentByExternalReference(reference: string): Promise<AsaasPayment | null>`.
- Produces: browser `checkoutRequestKey(payload: string, previous?: { payload: string; key: string }): string`.

- [ ] **Step 1: Write failing retry tests**

API: two identical calls return the same public token and invoke `createPayment` once; changed payload with a new key creates a separate charge; timeout after gateway creation calls `findPaymentByExternalReference` and persists the recovered payment ID. Browser: same serialized payload preserves the key, changed CPF/method/plan creates a new UUID.

- [ ] **Step 2: Verify the tests fail**

Run: `pnpm --filter @destak/api test -- checkout.idempotency.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/Checkout.test.tsx`  
Expected: FAIL because key/reconciliation are absent.

- [ ] **Step 3: Implement persistent checkout stages**

Require UUID in DTO. Insert the charge with the key before external calls; on P2002 load and return/resume that charge. Persist `CUSTOMER_CREATED` immediately after customer creation and `PAYMENT_CREATED` immediately after payment creation. Before creating a payment on retry, reconcile by `externalReference`. Store only sanitized gateway errors. Validate CPF check digits before any gateway call.

In the browser, serialize the exact outgoing payload and reuse the key only for an identical retry. Preserve form values on failure and clear the key only after successful navigation.

- [ ] **Step 4: Run checkout suites**

Run: `pnpm --filter @destak/api test -- checkout`  
Run: `pnpm --filter @destak/web test -- src/routes/Checkout.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/payments/checkout.service.ts apps/api/src/payments/checkout.controller.ts apps/api/src/payments/asaas.client.ts apps/api/src/payments/checkout.idempotency.spec.ts apps/web/src/routes/Checkout.tsx apps/web/src/routes/Checkout.test.tsx
git commit -m "feat(checkout): make payment creation idempotent"
```

### Task 5: Safe refund retry and financial verification

**Files:**
- Modify: `apps/api/src/admin/charges/charges.service.ts`
- Create: `apps/api/src/admin/charges/refund.retry.spec.ts`
- Modify: `apps/web/src/routes/AdminCharges.tsx`

**Interfaces:**
- `POST /admin/charges/:id/refund` retries the same `Refund` when status is `FAILED`.
- UI exposes `Retentar estorno` only for a failed refund.

- [ ] **Step 1: Write failing refund retry tests**

Assert `DONE` and `PROCESSING` return 409; `FAILED` reuses the same refund ID; gateway uncertainty first calls `getPayment`; already-refunded gateway state marks the local refund done without another refund POST; a second gateway failure keeps charge `PAID` and refund `FAILED`.

- [ ] **Step 2: Verify refund tests fail**

Run: `pnpm --filter @destak/api test -- refund.retry.spec.ts`  
Expected: FAIL because every existing refund currently blocks retry.

- [ ] **Step 3: Implement retry and UI state**

Reuse only the failed record, clear its error when retrying and preserve the unique charge constraint. Add the failed/retry status to the admin row without enabling duplicate submissions while busy.

- [ ] **Step 4: Run package-wide verification**

Run: `pnpm --filter @destak/api test`  
Run: `pnpm typecheck && pnpm lint`  
Expected: all API tests PASS and no type/lint errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/admin/charges/charges.service.ts apps/api/src/admin/charges/refund.retry.spec.ts apps/web/src/routes/AdminCharges.tsx
git commit -m "fix(payments): allow safe refund retries"
```
