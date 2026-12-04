# Asaas Financial Events and Refund Lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar o ciclo financeiro do Destak com recebimento apenas por `PAYMENT_RECEIVED`, estornos parciais/integrais conciliados, boleto cancelado, chargeback monitorado e retry sem duplicidade.

**Architecture:** Funções puras validam/sanitizam payloads e transições; serviços Nest persistem somente dados permitidos. O gateway é a referência de confirmação, enquanto migrations preservam histórico e workers usam aquisição atômica.

**Tech Stack:** NestJS 11, Prisma 6/PostgreSQL, Asaas v3, Jest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-28-asaas-production-design.md`.

## Global Constraints

- Somente `PAYMENT_RECEIVED` marca `PAID`, define `paidAt` e enfileira uma notificação para a escola; `PAYMENT_CONFIRMED` é apenas telemetria.
- Não criar/liberar acesso do aluno automaticamente no webhook; o admin libera manualmente após o aviso.
- `ASAAS_BASE_URL` não contém `/v3`, pois os paths do cliente já começam por `/v3`.
- Nunca persistir `creditCard`, `creditCardToken`, segredos ou payload integral.
- Migrations não apagam histórico; `PARTIALLY_REFUNDED` é distinto de `REFUNDED`.
- O responsável executa comandos/testes/migrations e cola as saídas; nenhuma task fecha sem RED→GREEN real.
- **Sem commits por padrão**, decisão vigente do responsável; cada task termina com checkpoint no ledger, não com commit obrigatório.

## Review Focus

- `PAYMENT_CONFIRMED` chegando antes de `PAYMENT_RECEIVED` não pode liberar pagamento nem notificação (Task 2, Step 1).
- Retenção de 10% e vários estornos parciais devem acumular corretamente até `REFUNDED` (Task 3, Step 1).
- `PAYMENT_BANK_SLIP_CANCELLED` e recusa de captura não podem ser confundidos com recebimento ou deleção (Task 4, Step 1).
- Enum de chargeback desconhecido deve ser preservado sem exceção (Task 5, Step 1).
- Worker e entrega simultânea do mesmo evento devem ter um único vencedor (Task 6, Step 1).

---

### Task 1: Close current checkout idempotency verification

**Files:**
- Modify: `apps/api/src/payments/checkout.service.ts`
- Modify: `apps/api/src/payments/checkout.idempotency.spec.ts`
- Modify: `apps/web/src/routes/Checkout.tsx`
- Modify: `apps/web/src/routes/Checkout.test.tsx`

**Interfaces:**
- Preserves `CheckoutInput.idempotencyKey: string`.
- Preserves `checkoutRequestKey(payload: string, previous?: { payload: string; key: string }): string`.
- Preserves `AsaasClient.findPaymentByExternalReference(reference: string): Promise<AsaasPayment | null>`.

- [ ] **Step 1: Run the existing RED regressions and record every failure**

Run: `pnpm --filter @destak/api test -- checkout.idempotency.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/Checkout.test.tsx`  
Expected: FAIL only on concrete residual behavior. Add/adjust a failing test for each failure before changing implementation; do not treat the suite as complete because the code exists.

- [ ] **Step 2: Implement only the residual fixes proved by those failures**

The implementation must keep one payment for identical payload+key, a new charge for changed payload+new key, `CUSTOMER_CREATED → PAYMENT_CREATED → READY`, reconciliation after timeout, P2002 recovery and CPF check digits before gateway writes. Browser retries preserve the key only for identical serialized payload.

- [ ] **Step 3: Re-run both checkout suites**

Run the two commands from Step 1.  
Expected: all API checkout idempotency tests and all web checkout tests PASS.

- [ ] **Step 4: Checkpoint**

Record commands/results in `.superpowers/sdd/2026-11-24-financial-integrity/progress.md` as A4 complete. **No commit.**

### Task 2: Received-only confirmation and sanitized financial payload

**Files:**
- Create: `apps/api/src/payments/webhook-payload.ts`
- Create: `apps/api/src/payments/webhook-payload.spec.ts`
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/api/src/payments/webhook.service.spec.ts`

**Interfaces:**
- Produces `sanitizeWebhookPayload(body: unknown): Prisma.InputJsonValue`.
- Produces `validateReceivedPayment(charge: { amountCents: number; method: ChargeMethod; externalReference: string; asaasPaymentId: string | null }, payment: WebhookPayment): { ok: true } | { ok: false; reason: string }`.
- `WebhookPayment` contains only `id`, `externalReference`, `status`, `value`, `billingType` and optional date fields needed for audit.

- [ ] **Step 1: Write failing semantics/privacy tests**

Required cases:

```ts
expect(sanitizeWebhookPayload(fullOfficialPayload)).not.toHaveProperty("payment.creditCard");
expect(sanitizeWebhookPayload(fullOfficialPayload)).not.toHaveProperty("payment.creditCardToken");
expect(validateReceivedPayment(charge1900, { ...received, value: 18.99 })).toEqual({ ok: false, reason: "AMOUNT_MISMATCH" });
expect(validateReceivedPayment(charge1900, { ...received, billingType: "BOLETO" })).toEqual({ ok: false, reason: "METHOD_MISMATCH" });
expect(validateReceivedPayment(charge1900, { ...received, status: "CONFIRMED" })).toEqual({ ok: false, reason: "STATUS_MISMATCH" });
```

Also prove `PAYMENT_CONFIRMED` is stored as `PROCESSED` without charge update/`paidAt`/notification; a valid `PAYMENT_RECEIVED` with unexpected object keys does not throw.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- webhook-payload.spec.ts webhook.service.spec.ts`  
Expected: FAIL because full payload is retained, amount/method/status are not checked and `CONFIRMED` currently pays.

- [ ] **Step 3: Implement allowlist sanitation, validation and received-only semantics**

Allow only `id`, `event`, `dateCreated`, `payment.id`, `externalReference`, `status`, `value`, `billingType`, approved date fields, `invoiceUrl`, `chargeback.status`, `chargeback.reason`, sanitized `refunds` and `additionalInfo.denialReason`. Validate all requirements from spec §6.5 before `PAID`. `PAYMENT_CONFIRMED` marks only the event `PROCESSED`; it does not require a matching charge.

- [ ] **Step 4: Run the tests**

Run the command from Step 2.  
Expected: PASS, including no sensitive data and no early `PAID`.

- [ ] **Step 5: Checkpoint**

Record RED→GREEN evidence in the ledger. **No commit.**

### Task 3: Partial/full refund lifecycle and safe retry

**Files:**
- Create: `apps/api/prisma/migrations/20261128210000_refund_lifecycle/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`
- Modify: `apps/api/src/payments/charge-state.ts`
- Modify: `apps/api/src/payments/charge-state.spec.ts`
- Modify: `apps/api/src/payments/asaas.client.ts`
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/api/src/payments/webhook.service.spec.ts`
- Modify: `apps/api/src/admin/charges/charges.service.ts`
- Create: `apps/api/src/admin/charges/refund.retry.spec.ts`
- Modify: `apps/web/src/routes/AdminCharges.tsx`
- Modify: `apps/web/src/routes/StudentArea.tsx`
- Modify: `apps/web/src/routes/PaymentStatus.tsx`
- Create: `apps/web/src/routes/StudentArea.test.tsx`
- Create: `apps/web/src/routes/PaymentStatus.test.tsx`

**Interfaces:**
- Adds `ChargeStatus.PARTIALLY_REFUNDED`.
- Adds `Refund.asaasRefundId @unique`; removes uniqueness from `Refund.chargeId`.
- Adds `refundChargeStatus(totalRefundedCents: number, amountCents: number): "PARTIALLY_REFUNDED" | "REFUNDED" | null`.
- Adds `PAYMENT_REFUND_IN_PROGRESS`, `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_DENIED` handling.

- [ ] **Step 1: Write failing lifecycle and retry tests**

Required assertions:

```ts
expect(refundChargeStatus(0, 10000)).toBeNull();
expect(refundChargeStatus(9000, 10000)).toBe("PARTIALLY_REFUNDED");
expect(refundChargeStatus(10000, 10000)).toBe("REFUNDED");
expect(refundChargeStatus(12000, 10000)).toBe("REFUNDED");
expect(transitionCharge("PAID", "PARTIALLY_REFUNDED")).toEqual({ action: "apply", status: "PARTIALLY_REFUNDED" });
expect(transitionCharge("PARTIALLY_REFUNDED", "REFUNDED")).toEqual({ action: "apply", status: "REFUNDED" });
expect(transitionCharge("PARTIALLY_REFUNDED", "PAID")).toEqual({ action: "noop" });
```

Also test: PENDING response never marks DONE; partial DONE creates `PARTIALLY_REFUNDED`; partials 4000+6000 complete to `REFUNDED`; DENIED preserves previous status and marks only the relevant refund FAILED; multiple refunds use distinct `asaasRefundId`; repeated gateway ID is idempotent; retry reuses a FAILED local row and calls `getPayment` before another refund POST; UI shows `estorno parcial`.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- charge-state.spec.ts refund.retry.spec.ts webhook.service.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/PaymentStatus.test.tsx src/routes/StudentArea.test.tsx`  
Expected: FAIL because partial state/multi-refund/async completion are absent.

- [ ] **Step 3: Implement migration and lifecycle**

Migration adds enum value, drops `Refund_chargeId_key`, and creates unique `Refund_asaasRefundId_key` without deleting rows. Expand `AsaasPayment.refunds` with `id/status/value/transactionReceiptUrl`; only `DONE` counts. `REFUND_IN_PROGRESS` and DENIED preserve previous charge status. Manual second refund remains 409, while distinct gateway refunds remain in history. A synchronous PENDING response keeps `PROCESSING`; webhook/DONE reconciliation completes status based on accumulated value.

- [ ] **Step 4: Run tests and Prisma validation**

Run the commands from Step 2 and, in `apps/api`, `pnpm exec prisma validate && pnpm exec prisma generate`.  
Expected: all tests PASS and schema valid.

- [ ] **Step 5: Checkpoint**

Record tests and generated-client output in the ledger. **No commit.**

### Task 4: Boleto cancellation and card capture refusal

**Files:**
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/api/src/payments/webhook.service.spec.ts`
- Modify: `apps/web/src/routes/PaymentStatus.tsx`
- Modify: `apps/web/src/routes/PaymentStatus.test.tsx`

**Interfaces:**
- Handles `PAYMENT_BANK_SLIP_CANCELLED` only as `PENDING`/`OVERDUE → CANCELED`.
- Handles `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED` as `UNMATCHED`, leaving the charge unpaid.

- [ ] **Step 1: Write failing boleto/capture tests**

`PAYMENT_BANK_SLIP_CANCELLED` on PENDING and OVERDUE becomes CANCELED; on PAID it does not regress and goes to review. PaymentStatus for canceled boleto hides all pay links and shows that a new charge is needed. Capture refusal never becomes PAID and returns `review:true`.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- webhook.service.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/PaymentStatus.test.tsx`  
Expected: FAIL because these events are ignored.

- [ ] **Step 3: Implement event-specific behavior**

Do not treat bank-slip registration cancellation as payment deletion or charge deletion. Keep the original financial history and remove payment CTAs for the canceled registration. Capture refusal records `UNMATCHED` for admin retry/reissue, without automatic PAID/CANCELED.

- [ ] **Step 4: Run tests**

Run the commands from Step 2.  
Expected: PASS.

- [ ] **Step 5: Checkpoint**

Record evidence in the ledger. **No commit.**

### Task 5: Chargeback monitoring without implicit financial transitions

**Files:**
- Create: `apps/api/prisma/migrations/20261128220000_chargeback_fields/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`
- Modify: `apps/api/src/payments/webhook-payload.ts`
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/api/src/payments/webhook.service.spec.ts`
- Modify: `apps/api/src/admin/overview/overview.service.ts`
- Modify: `apps/web/src/routes/AdminCharges.tsx`

**Interfaces:**
- Adds `Charge.chargebackStatus: string | null` and `Charge.chargebackReason: string | null`.
- Handles `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`, `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`.

- [ ] **Step 1: Write failing chargeback tests**

Request sets `chargebackStatus=REQUESTED`; dispute sets `IN_DISPUTE`; reversal sets `REVERSED`. None changes `ChargeStatus`, `paidAt`, or payment notifications. Unknown enum `NEW_FUTURE_REASON` is stored verbatim without throwing. Overview includes a `CHARGEBACK_PENDENTE` flag without exposing card data.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- webhook.service.spec.ts overview`  
Expected: FAIL because chargeback fields and monitoring do not exist.

- [ ] **Step 3: Implement additive fields and event handling**

Persist only status/reason, never card/token. Chargeback is an operational risk flag, not a refund. Reversal does not recreate `paidAt` or emit a new payment notification. Preserve unknown enum values for forward compatibility.

- [ ] **Step 4: Run tests and Prisma validation**

Run the command from Step 2 and, in `apps/api`, `pnpm exec prisma validate && pnpm exec prisma generate`.  
Expected: PASS and schema valid.

- [ ] **Step 5: Checkpoint**

Record evidence in the ledger. **No commit.**

### Task 6: Atomic webhook retry worker with lease

**Files:**
- Create: `apps/api/prisma/migrations/20261128223000_webhook_processing_lease/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/src/payments/webhook-retry.service.ts`
- Create: `apps/api/src/payments/webhook-retry.service.spec.ts`
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/api/src/payments/payments.module.ts`

**Interfaces:**
- Adds `WebhookEvent.processingAt: Date | null`.
- Produces `WebhookService.processExisting(eventId: string): Promise<WebhookResult>`.
- Produces `WebhookRetryService.flushDue(now?: Date): Promise<number>`.

- [ ] **Step 1: Write failing worker concurrency tests**

Two flushDue calls select the same FAILED event, but only the conditional update returning `count=1` calls `processExisting`. An incoming duplicate while `PROCESSING` returns duplicate and does not process again. A stale `PROCESSING` older than 2 minutes is reclaimable; `UNMATCHED` is never retried; successful processing clears `processingAt` and failure restores FAILED with backoff.

- [ ] **Step 2: Verify worker tests fail**

Run: `pnpm --filter @destak/api test -- webhook-retry.service.spec.ts`  
Expected: FAIL because no worker or `processExisting` exists.

- [ ] **Step 3: Implement atomic claim and shared processing**

Add `processingAt`. Claim FAILED events with conditional `updateMany` to `PROCESSING`; only the winner invokes the shared `processExisting`. `handle()` uses the same processing path for fresh and duplicate events and treats `PROCESSING` as duplicate. `UNMATCHED` requires manual reconciliation. Never enqueue another Asaas operation while retrying an event.

- [ ] **Step 4: Run retry and all financial tests**

Run: `pnpm --filter @destak/api test -- webhook`  
Expected: retry and all webhook suites PASS.

- [ ] **Step 5: Checkpoint**

Record concurrency evidence in the ledger. **No commit.**

### Task 7: Full financial regression gate

**Files:**
- Modify only files required by a regression proved in this task.

- [ ] **Step 1: Run the complete API/web suites and typecheck/lint**

Run: `pnpm --filter @destak/api test`  
Run: `pnpm --filter @destak/web test`  
Run: `pnpm typecheck && pnpm lint`  
Expected: all tests PASS and no type/lint errors. If anything fails, write the reproducing failing test first, implement the fix and rerun the affected suite before the full gate.

- [ ] **Step 2: Apply all migrations in development**

Run in `apps/api`: `pnpm exec prisma migrate deploy && pnpm exec prisma generate`  
Expected: all migrations applied without deleting history and Prisma Client generated.

- [ ] **Step 3: Checkpoint the financial package**

Record full-suite counts, migration output and remaining external blockers in the ledger. **No commit and no production activation.**
