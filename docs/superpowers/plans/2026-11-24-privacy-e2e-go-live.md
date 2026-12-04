# Privacy, E2E and Go-live Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar o ciclo de privacidade da mídia/dados e produzir evidências automatizadas e operacionais para colocar o sistema em produção com segurança.

**Architecture:** Rascunhos de mídia permanecem privados até a publicação consentida; retenção e reconciliação rodam como jobs observáveis. Testes de integração/E2E provam os fluxos críticos e uma checklist rastreia as operações que dependem do responsável.

**Tech Stack:** NestJS Schedule, Supabase Storage, Prisma/PostgreSQL, Playwright, axe-core, GitHub Actions, Cloudflare Workers/Railway.

**Spec:** `docs/superpowers/specs/2026-11-24-production-readiness-design.md` (Pacote D).

## Global Constraints

- Nenhuma mídia nova se torna pública antes de `consentImage=true` e publicação explícita.
- Nenhum teste CI usa banco, bucket, Asaas ou Evolution de produção.
- Prazos: logs operacionais 6 meses; registros fiscais 5 anos; mídia até revogação; backup 30 dias.
- O responsável executa deploy, rotação de segredos, restore e checklist real; o agente não declara essas ações concluídas sem evidência.

## Review Focus

- Despublicar/excluir mídia deve remover a cópia pública mesmo quando uma chamada ao Storage falha (Task 1, Step 1 e teste de retry).
- Um registro fiscal com 5 anos menos 1 segundo não pode ser apagado (Task 2, Step 1).
- Erros HTTP e logs devem expor request ID sem vazar senha/cookie/token/corpo de WhatsApp (Task 3, Step 1).
- Duas ações simultâneas de checkout/refresh devem ser exercitadas de ponta a ponta, não só com mocks isolados (Task 4, Step 1).
- CSP ou cookie só pode ser considerado válido no domínio final real (Task 5, Step 1).

---

### Task 1: Private draft media and consented public lifecycle

**Files:**
- Create: `apps/api/prisma/migrations/20261124220000_carousel_media_path/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`
- Modify: `apps/api/src/media/media-storage.service.ts`
- Create: `apps/api/src/media/media-storage.service.spec.ts`
- Modify: `apps/api/src/admin/carousel/carousel.service.ts`
- Modify: `apps/api/src/admin/carousel/carousel.controller.ts`
- Create: `apps/api/src/admin/carousel/carousel.media.spec.ts`
- Modify: `apps/api/src/public/public.controller.ts`
- Modify: `apps/web/src/routes/AdminProof.tsx`
- Modify: `.env.example`

**Interfaces:**
- Upload response remains `{ url, path, contentType, size, originalSize }`, but `url` is a 10-minute signed draft preview.
- Produces `publishDraft(path): Promise<{ path: string; url: string }>` and `unpublishMedia(publicPath): Promise<{ draftPath: string }>`.
- `CarouselItem.mediaPath String?` identifies draft/public object; public API only returns published public URLs.

- [ ] **Step 1: Write failing media lifecycle tests**

Assert new upload targets the private draft bucket and returns an expiring signed URL; publish without consent never copies publicly; publish with consent copies then marks public; unpublish copies back to draft before deleting public; delete removes both copies. A failed Storage call leaves `published=false` and enough path data to retry safely.

- [ ] **Step 2: Verify media tests fail**

Run: `pnpm --filter @destak/api test -- media-storage.service.spec.ts carousel.media.spec.ts`  
Expected: FAIL because every upload currently goes to the public bucket.

- [ ] **Step 3: Implement draft/public transitions**

Add `SUPABASE_PRIVATE_BUCKET` and keep `SUPABASE_BUCKET` for public content. Store only `mediaPath` for drafts; never persist the signed URL as public content. Generate fresh signed previews for admin reads. During publish, copy to public first and update DB only after success; during unpublish, secure the private copy before public deletion. Preserve legacy public `imageUrl` items read-only until individually migrated.

- [ ] **Step 4: Run media and public carousel tests**

Run: `pnpm --filter @destak/api test -- media carousel public`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma apps/api/src/media apps/api/src/admin/carousel apps/api/src/public/public.controller.ts apps/web/src/routes/AdminProof.tsx .env.example
git commit -m "feat(media): keep drafts private until consented publication"
```

### Task 2: Tested retention and fiscal-boundary purge

**Files:**
- Create: `apps/api/src/prisma/retention.service.ts`
- Create: `apps/api/src/prisma/retention.service.spec.ts`
- Modify: `apps/api/src/prisma/prisma.module.ts`
- Modify: `docs/ops/lgpd-ops.md`

**Interfaces:**
- Produces `RetentionService.runDaily(now?: Date): Promise<RetentionReport>`.
- `RetentionReport` contains counts per entity, never personal data.
- Operational logs expire at 6 months; fiscal charge/refund records and financial audit expire only after 5 years.

- [ ] **Step 1: Write failing retention boundary tests**

Use fixed timestamps. Expired sessions and used/expired password tokens are removed; notifications and nonfinancial audit at 6 months minus 1ms remain, at boundary are deleted; charge at 5 years minus 1ms remains; anonymized student is purged only when every linked fiscal record is beyond 5 years and no active enrollment exists. No `deletedAt:null` student is ever purged.

- [ ] **Step 2: Verify retention tests fail**

Run: `pnpm --filter @destak/api test -- retention.service.spec.ts`  
Expected: FAIL because no retention service exists.

- [ ] **Step 3: Implement idempotent daily retention**

Run daily with small batches and deterministic cutoff dates. Delete operational data only after its cutoff; handle anonymized students in transactions that delete dependent lessons/reports/enrollments before user/student and eligible fiscal records. Record only aggregate counts and errors. Document restoration and manual legal-hold procedures.

- [ ] **Step 4: Run retention tests and verify docs**

Run: `pnpm --filter @destak/api test -- retention.service.spec.ts`  
Expected: PASS, including exact cutoff boundaries and second-run idempotency.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/prisma/retention.service.ts apps/api/src/prisma/retention.service.spec.ts apps/api/src/prisma/prisma.module.ts docs/ops/lgpd-ops.md
git commit -m "feat(privacy): enforce data retention boundaries"
```

### Task 3: Request IDs, safe errors and actionable operational health

**Files:**
- Create: `apps/api/src/common/request-id.middleware.ts`
- Create: `apps/api/src/common/http-exception.filter.ts`
- Create: `apps/api/src/common/request-context.ts`
- Create: `apps/api/src/common/observability.spec.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/src/admin/overview/overview.service.ts`
- Modify: `apps/api/src/admin/overview/overview.controller.ts`
- Modify: `apps/web/src/routes/AdminArea.tsx`

**Interfaces:**
- Responses and error bodies include `x-request-id`/`requestId`.
- Overview adds `webhookStuckCount`, `oldestQueuedNotificationAt`, `dbStatus` and pending keys `WEBHOOK_PENDENTE`/`FILA_WHATSAPP_ATRASADA`.

- [ ] **Step 1: Write failing observability tests**

Supertest: successful and 4xx/5xx responses share the same request ID header/body; an invalid incoming request ID is replaced; logs contain no `authorization`, `cookie`, `password`, token or WhatsApp body. Overview flags a retryable webhook older than 10 minutes and a queued notification older than 15 minutes.

- [ ] **Step 2: Verify observability tests fail**

Run: `pnpm --filter @destak/api test -- observability.spec.ts overview`  
Expected: FAIL because request context/stuck alerts are absent.

- [ ] **Step 3: Implement safe request context and pending flags**

Generate `crypto.randomUUID()` unless a bounded safe incoming ID exists. Store it in AsyncLocalStorage, return it in headers/errors and emit method/route/status/duration only. Map unknown errors to generic 500 without stack/PII. Add count/oldest-date queries and actionable links in the existing overview.

- [ ] **Step 4: Run API and overview web tests**

Run: `pnpm --filter @destak/api test -- observability overview`  
Run: `pnpm --filter @destak/web test -- src/routes/AreaShell.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/common apps/api/src/main.ts apps/api/src/admin/overview apps/web/src/routes/AdminArea.tsx
git commit -m "feat(ops): add safe request tracing and stuck-work alerts"
```

### Task 4: Critical integration/E2E and accessibility pipeline

**Files:**
- Create: `apps/api/test/financial-flow.e2e-spec.ts`
- Create: `apps/api/test/auth-flow.e2e-spec.ts`
- Modify: `apps/api/test/jest-e2e.json`
- Create: `apps/web/e2e/checkout-pix.spec.ts`
- Create: `apps/web/e2e/auth-and-removal.spec.ts`
- Create: `apps/web/e2e/accessibility.spec.ts`
- Modify: `apps/web/package.json`
- Modify: `apps/web/playwright.config.ts`
- Create: `.github/workflows/ci.yml`
- Modify: `pnpm-lock.yaml` (only via pnpm install for `@axe-core/playwright`)

**Interfaces:**
- CI uses PostgreSQL 16 service + `TEST_DATABASE_URL`; Asaas/Evolution are deterministic mocks.
- Playwright webServer starts the real web app; API integration runs migrations against an ephemeral test schema.
- Accessibility tests fail on serious/critical axe violations.

- [ ] **Step 1: Write the critical failing scenarios**

Cover: Pix checkout → two webhooks → one PAID transition/one notification; out-of-order PAID/OVERDUE; parallel refresh; provisional password blocked from admin API; refund gateway failure then retry; anonymized/permanent removal preview. Playwright: keyboard-only dialog/drawer, runtime content update and axe on landing/login/admin.

- [ ] **Step 2: Run each new scenario before fixing residual issues**

Run: `cd apps/api && pnpm test:e2e`  
Run: `pnpm --filter @destak/web test:e2e`  
Expected: new scenarios fail where behavior is incomplete; existing smoke tests remain green. Do not weaken assertions to obtain green.

- [ ] **Step 3: Implement only remaining integration fixes and CI workflow**

Keep external providers mocked at their HTTP boundary, not by skipping service logic. CI: checkout, pnpm 9.15, Node 22, frozen install, Prisma generate, typecheck, lint, unit tests, build, Chromium install and E2E with ephemeral PostgreSQL. Add `pnpm audit --prod --audit-level=high`; update vulnerable direct dependencies deliberately rather than `audit fix --force`.

- [ ] **Step 4: Run the complete CI command set locally**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`  
Run: `cd apps/api && pnpm test:e2e`  
Run: `pnpm --filter @destak/web test:e2e`  
Expected: all PASS; attach Playwright report on any failure.

- [ ] **Step 5: Commit**

```bash
git add apps/api/test apps/web/e2e apps/web/package.json apps/web/playwright.config.ts .github/workflows/ci.yml pnpm-lock.yaml
git commit -m "test: cover critical financial auth and accessibility flows"
```

### Task 5: Domain-tight CSP and evidence-based go-live checklist

**Files:**
- Create: `apps/web/scripts/generate-headers.mjs`
- Create: `apps/web/scripts/generate-headers.test.mjs`
- Modify: `apps/web/package.json`
- Modify: `apps/web/public/_headers`
- Create: `docs/ops/go-live-checklist.md`
- Modify: `docs/ops/railway-setup.md`
- Modify: `README.md`

**Interfaces:**
- Build generates `_headers` from `API_PUBLIC_URL` and `SUPABASE_URL`, rejecting non-HTTPS production values.
- Checklist records executor/date/evidence for domain, cookie, backup restore, rate limit, secrets, webhook and E2E.

- [ ] **Step 1: Write failing CSP/checklist tests**

Assert generated `connect-src` contains only self + exact API/Supabase origins; `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'` remain; arbitrary `https:` is absent. HTTP or malformed origins fail the production build. Checklist cannot be marked complete while any evidence field is empty.

- [ ] **Step 2: Verify header generator tests fail**

Run: `node --test apps/web/scripts/generate-headers.test.mjs`  
Expected: FAIL because generator does not exist and current `connect-src` allows arbitrary HTTPS.

- [ ] **Step 3: Implement generated headers and operational checklist**

Generate from environment during build; retain `style-src 'unsafe-inline'` only while inline dynamic styles remain and document its removal separately. Keep `img-src`/`media-src` limited to actual storage/data QR needs. Document same-site custom domains, cookie verification, one API replica until distributed rate limiting, Cloudflare rate-limit rules, secret rotation, 30-day backup and an actual timed restore test.

- [ ] **Step 4: Execute go-live verification in development first**

Run generator tests and full build; then the responsible person follows `docs/ops/go-live-checklist.md` in development. Expected evidence: refresh survives reload on real subdomains, invalid origin fails CSRF/CORS, CSP reports no required-resource violation, backup restore succeeds and rollback is documented.

- [ ] **Step 5: Commit and hand off for production evidence**

```bash
git add apps/web/scripts/generate-headers.mjs apps/web/scripts/generate-headers.test.mjs apps/web/package.json apps/web/public/_headers docs/ops/go-live-checklist.md docs/ops/railway-setup.md README.md
git commit -m "chore(deploy): tighten CSP and require go-live evidence"
```

Production is approved only after the same checklist is executed against production by the responsible person; no task in this plan marks that external gate complete automatically.
