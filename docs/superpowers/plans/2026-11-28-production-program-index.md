# Destak — Production Program Index

**Approved spec:** `docs/superpowers/specs/2026-11-28-asaas-production-design.md`

## Execution order

### 1. Financial events and refund lifecycle

Plan: `2026-11-28-asaas-financial-events.md`

Seven tasks, starting with verification of the unverified A4 implementation and including A5 inside the complete refund lifecycle. Do not start with `PAYMENT_RECEIVED` in production before this package is green.

Deliverable: received-only confirmation, sanitized/validated webhooks, partial/full refunds, boleto cancellation, chargeback monitoring and atomic retry.

### 2. Production configuration and runbook

Plan: `2026-11-28-asaas-production-rollout.md`

Four tasks covering fail-fast environment checks, Asaas headers, Railway migration/deploy docs, operational runbook and production-like E2E. The runbook separates no-key homologation from real controlled operation.

Deliverable: a deployment that can be configured and validated without creating real charges prematurely.

### 3. Authentication and administration security

Existing plan: `2026-11-24-auth-production-security.md`

Five tasks covering production/cookie checks, server-enforced password rules, session rotation/revocation, step-up for password links and settings/audit validation.

Deliverable: no provisional/stale token can invoke protected APIs, sensitive admin actions are confirmed and audited.

### 4. Admin/public UX

Existing plan: `2026-11-24-admin-public-ux.md`

Six tasks covering removal preview, removed state, plan highlight, runtime public revalidation, resilient forms/resources, accessible dialogs/drawer and paginated lists.

Deliverable: the admin can operate safely and the public site reflects publications without a manual rebuild.

### 5. Privacy, E2E and operational acceptance

Existing plan: `2026-11-24-privacy-e2e-go-live.md`

Five tasks covering private draft media, retention, request IDs/health, critical integration/accessibility tests and domain-tight CSP/go-live evidence.

Deliverable: privacy lifecycle and automated/operational evidence are complete.

### 6. Actual controlled go-live

Execute `docs/ops/asaas-production.md`, produced in Step 2, only after:

- all financial and deployment checks are green;
- no provisional/stale authentication path remains;
- required UX corrections are working;
- media/RLS/backup/retention/CSP are verified;
- real Q-17 content is present;
- production Evolution uses its own credentials and connected instance;
- production credentials that circulated in test were rotated;
- the responsible person has recorded evidence for each runbook step.

## Rules

- The 2026-11-28 spec is authoritative for payment event semantics and refund/chargeback behavior. Older specs remain in force for their respective B/C/D subsystems.
- Do not redo A1–A3: they already have green evidence. A4 requires Task 1 verification; A5 is included in Financial Events Task 3.
- Execute one package at a time in the same working tree; no parallel edits to shared payment files.
- The responsible person runs commands/tests/migrations/deploy and pastes output. No task closes without actual evidence.
- **No commits by default.** Use `.superpowers/sdd/2026-11-24-financial-integrity/progress.md` and package-specific ledgers for checkpoints.
- Real credentials and real production evidence never go into docs, chat, fixtures or logs.

## Acceptance gate

Production is complete only when automated checks are green **and** the responsible person provides the manual evidence: valid production webhook, controlled real operation, reconciliation, no duplicate effects, working rollback and successful backup restore.
