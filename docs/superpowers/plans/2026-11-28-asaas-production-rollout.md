# Asaas Production Configuration and Rollout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Configurar o ambiente de produção com validação fail-safe, deploy com migrations comprovadas, webhook Asaas correto e uma liberação gradual baseada em evidências.

**Architecture:** A aplicação valida a configuração antes do boot, o Asaas usa apenas credenciais do ambiente correspondente e o runbook separa configuração, homologação sem cobrança, operação controlada e contingência.

**Tech Stack:** NestJS 11, Node 22, Prisma 6, Railway, Cloudflare, Asaas v3, Jest/Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-asaas-production-design.md`.

## Global Constraints

- `ASAAS_BASE_URL=https://api.asaas.com` em produção, sem `/v3`; sandbox permanece somente em desenvolvimento.
- `PAYMENT_RECEIVED` é o único evento que marca `PAID`; `PAYMENT_CONFIRMED` é telemetria.
- Nenhuma chave, token ou segredo real entra em documentos, logs, frontend ou testes.
- O responsável executa deploy, dashboard, comandos e operação real controlada; o agente não declara essas ações concluídas sem evidência.
- **Sem commits por padrão**; checkpoints no ledger. Nenhuma ativação de produção antes da Fase B do runbook.

## Review Focus

- Base com `/v3` ou chave `$aact_hmlg_` deve abortar o boot de produção (Task 1, Step 1).
- Webhook token curto/com espaços ou URL localhost deve ser rejeitado (Task 1, Step 1).
- Deploy sem migration comprovada não pode ser tratado como saudável (Task 2, Step 1).
- `PAYMENT_CONFIRMED` antes de `PAYMENT_RECEIVED` não pode liberar pagamento no E2E (Task 4, Step 1).
- Remover a API key deve pausar novas cobranças sem apagar eventos antigos nem trocar o token (Task 4, Step 2).

---

### Task 1: Production configuration validation and Asaas headers

**Files:**
- Create: `apps/api/src/config/production-env.ts`
- Create: `apps/api/src/config/production-env.spec.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/src/payments/asaas.client.ts`
- Create: `apps/api/src/payments/asaas.headers.spec.ts`

**Interfaces:**
- Produces `validateProductionEnv(env: NodeJS.ProcessEnv): void`.
- Every Asaas request includes `User-Agent: DestakAutoescola/1.0` and `access_token` only server-side.

- [ ] **Step 1: Write failing production configuration/header tests**

Assert rejection of: fallback/short JWT; missing DB/direct DB; HTTP or localhost public URLs; empty CORS; `ASAAS_BASE_URL` with `/v3` or sandbox; key `$aact_hmlg_`; webhook token shorter than 32, longer than 255 or containing spaces. Assert valid fixture with `https://api.asaas.com`, `$aact_prod_FAKE`, 64-char token and HTTPS URLs passes. Header test proves exact User-Agent and no API key in logs.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- production-env.spec.ts asaas.headers.spec.ts`  
Expected: FAIL because production boot accepts unsafe config and User-Agent is absent.

- [ ] **Step 3: Implement fail-fast validation and headers**

Call validation before Nest creation when `NODE_ENV=production`. Do not require Asaas credentials when intentionally running the “homologação sem cobrança” phase, but if a key exists it must be production. Never accept sandbox URL/key in production. Keep development/test fixtures independent of real credentials.

- [ ] **Step 4: Run configuration and payment header tests**

Run the command from Step 2.  
Expected: PASS, with invalid configs failing before Nest starts.

- [ ] **Step 5: Checkpoint**

Record tested invalid/valid combinations in the ledger. **No commit.**

### Task 2: Verified Railway migration and corrected deployment documentation

**Files:**
- Modify: `railway.json`
- Modify: `apps/api/Dockerfile` (only if the deploy test proves a command/path issue)
- Modify: `.env.example`
- Modify: `docs/ops/railway-setup.md`
- Modify: `README.md`
- Create: `apps/api/src/config/deploy-files.spec.ts`

**Interfaces:**
- `railway.json.deploy.preDeployCommand = "pnpm --filter @destak/api exec prisma migrate deploy"`.
- Docs use `https://api.asaas.com` (without `/v3`), `/api/v1/webhooks/asaas` and `/api/v1` in `VITE_API_URL`.

- [ ] **Step 1: Write failing deploy-file assertions**

Parse `railway.json` and assert the exact preDeployCommand, Dockerfile start path `apps/api/dist/main.js`, one replica and `/health`. Read docs and reject: `ASAAS_BASE_URL=https://api.asaas.com/v3`, `https://api.destak.com.br/api/webhooks/asaas` and `VITE_API_URL=https://api.destak.com.br` without `/api/v1`. Assert `.env.example` documents the 32–255 webhook token and no real secret.

- [ ] **Step 2: Verify deploy tests fail**

Run: `pnpm --filter @destak/api test -- deploy-files.spec.ts`  
Expected: FAIL because preDeployCommand is absent and docs contain outdated values.

- [ ] **Step 3: Implement deployment and documentation corrections**

Add the preDeployCommand; do not add automatic production seed. Keep Dockerfile start path consistent with `railway.json`. Correct all Asaas/webhook/frontend URLs, production variable examples and the README’s stale version/state/content requirements. Update runbook commands only after confirming their current pnpm syntax.

- [ ] **Step 4: Run deploy-file and API configuration tests**

Run: `pnpm --filter @destak/api test -- deploy-files.spec.ts production-env.spec.ts`  
Expected: PASS. Also run `pnpm --filter @destak/api build` and expect the emitted start path to exist.

- [ ] **Step 5: Checkpoint**

Record config tests and build output in the ledger. **No commit.**

### Task 3: Production dashboard runbook and evidence checklist

**Files:**
- Create: `docs/ops/asaas-production.md`
- Create: `apps/api/src/config/asaas-runbook.spec.ts`

**Interfaces:**
- Runbook contains no secrets and has explicit owners, evidence fields and rollback criteria for each external step.

- [ ] **Step 1: Write failing runbook completeness checks**

Require exact webhook URL, `SEQUENTIALLY`, token rules, all events from spec §6.1.1, official production IPs, business-domain requirement, log path, no-key homologation, controlled real operation and removal of API key for rollback. Reject any actual `$aact_` credential or Evolution key in the document.

- [ ] **Step 2: Verify runbook test fails**

Run: `pnpm --filter @destak/api test -- asaas-runbook.spec.ts`  
Expected: FAIL because the runbook does not exist.

- [ ] **Step 3: Write the operational runbook**

Include:

1. Confirm domain ownership and register the business domain in Asaas.
2. Generate/store production API key only in Railway; never in chat/frontend.
3. Deploy without `ASAAS_API_KEY` and verify `/health`.
4. Configure `Menu do usuário → Integrações → Webhooks` with `https://api.destak.com.br/api/v1/webhooks/asaas`, Enabled on, Interrupted off and `SEQUENTIALLY`.
5. Configure token and all events from the approved spec; do not add unsupported events merely for volume.
6. Test 401 without token, `UNMATCHED` with valid token, duplicate with no new effect, and inspect `Integrações → Logs de Webhooks`.
7. Execute one controlled real Pix charge, then boleto/card after Pix succeeds.
8. Record date, executor, payment ID, externalReference, HTTP result, local charge result and notification count for every validation.
9. Rollback by removing API key only; keep webhook/token and historic events intact.

- [ ] **Step 4: Run documentation checks**

Run the command from Step 2.  
Expected: PASS, including no real secret and all mandatory operational evidence fields.

- [ ] **Step 5: Checkpoint**

Link the runbook in the ledger. **No commit.**

### Task 4: Production-like E2E and controlled go-live gate

**Files:**
- Create: `apps/api/test/production-webhook-flow.e2e-spec.ts`
- Create: `apps/web/e2e/checkout-production-flow.spec.ts`
- Modify: `apps/web/playwright.config.ts`
- Create: `.github/workflows/ci.yml`
- Modify: `docs/ops/asaas-production.md`

**Interfaces:**
- E2E uses ephemeral PostgreSQL and mocked Asaas/Evolution HTTP boundaries; production credentials are never used in CI.
- Final manual gate references `docs/ops/asaas-production.md` evidence fields.

- [ ] **Step 1: Write failing end-to-end scenarios**

API: checkout → CONFIRMED (no PAID) → RECEIVED (one PAID/one notification) → duplicate RECEIVED (no effect) → partial refund → full accumulated refund. Include boleto cancellation, chargeback and worker×delivery concurrency. Web: checkout preserves idempotency key and canceled boleto exposes no payment CTA.

- [ ] **Step 2: Run scenarios and prove remaining failures**

Run: `cd apps/api && pnpm test:e2e`  
Run: `pnpm --filter @destak/web test:e2e`  
Expected: new scenarios fail where behavior is incomplete; existing suites remain green. Fix each failure only after its RED is observed.

- [ ] **Step 3: Implement CI and finalize the manual gate**

CI runs Node 22/pnpm 9.15, frozen install, Prisma generate, typecheck, lint, unit tests, build, API E2E and Playwright with ephemeral DB. Add the final manual checklist to the runbook: no-key deploy, dashboard validation, real controlled operation, reconciliation, backup restore and rollback evidence.

- [ ] **Step 4: Run full verification and execute the external gate**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`  
Run: `cd apps/api && pnpm test:e2e`  
Run: `pnpm --filter @destak/web test:e2e`  
Expected: all PASS. Only then does the responsible person execute the runbook in production and attach evidence. Production is not declared active by code completion alone.

- [ ] **Step 5: Checkpoint**

Record CI outputs and, separately, the responsible person’s production evidence. **No commit unless explicitly authorized later.**
