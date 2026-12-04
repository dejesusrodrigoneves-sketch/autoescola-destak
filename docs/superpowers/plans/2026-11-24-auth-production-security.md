# Authentication and Production Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer autorização, revogação, operações de senha e configuração falharem de forma segura no servidor e em produção.

**Architecture:** Um validador de ambiente bloqueia boot inválido; o guard consulta a versão atual do usuário e o servidor aplica `mustChangePassword`. Sessões usam rotação atômica e versionamento, enquanto ações sensíveis exigem confirmação elevada e auditoria.

**Tech Stack:** NestJS 11, JWT, Argon2id, Prisma/PostgreSQL, Jest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-24-production-readiness-design.md` (Pacote B).

## Global Constraints

- Não pedir senha antiga na troca voluntária; depois dela, todas as sessões caem.
- Não usar `SameSite=None` nem desabilitar CSRF/CORS para resolver domínios.
- Nenhum segredo real aparece em fixture, log ou teste.
- Executar o Pacote A e mergear antes de começar; o token do webhook é alterado aqui sem reabrir sua máquina de estados.

## Review Focus

- Conta bloqueada ou com papel alterado deve perder acesso na próxima requisição (Task 2, Step 1).
- Senha provisória só acessa as rotas explicitamente liberadas (Task 2, Step 1).
- Duas renovações paralelas do mesmo refresh não podem produzir duas sessões válidas (Task 3, Step 1).
- Produção sem banco/JWT forte ou com site/API fora do domínio configurado não deve subir (Task 1, Step 1).
- Link de redefinição e configurações inválidas não podem contornar validação/auditoria (Tasks 4 e 5, Step 1).

---

### Task 1: Production environment and same-site cookie validation

**Files:**
- Create: `apps/api/src/config/env.ts`
- Create: `apps/api/src/config/env.spec.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/auth/auth.controller.ts`
- Modify: `apps/api/src/health/health.controller.ts`

**Interfaces:**
- Produces: `validateRuntimeEnv(env: NodeJS.ProcessEnv): void`.
- Produces: `refreshCookieOptions(env: NodeJS.ProcessEnv): CookieOptions`.
- Produces: production health `503` when DB is absent/error.

- [ ] **Step 1: Write failing environment tests**

Assert production rejects: fallback/short JWT, missing DB, HTTP public URLs, empty CORS, missing webhook secret and hosts outside `COOKIE_DOMAIN=".destak.com.br"`. Assert development still permits localhost and test fixtures use fake values. Cookie assertions include `httpOnly:true`, `secure` only in production, `sameSite:"strict"`, path `/api/v1/auth` and domain only when configured.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- env.spec.ts`  
Expected: FAIL because validators do not exist.

- [ ] **Step 3: Implement fail-fast validation**

Call `validateRuntimeEnv(process.env)` before Nest creation. Production requires strong JWT, DB/direct DB, HTTPS `APP_PUBLIC_URL`/`API_PUBLIC_URL`, explicit CORS, Asaas production URL/key/webhook token and Evolution config (or an explicit `WHATSAPP_ENABLED=false` that leaves failures visible). Require both public hosts to end with the configured cookie domain. Remove the JWT fallback outside development/test. Set cookie domain/options centrally and make production health fail without DB.

- [ ] **Step 4: Run configuration and auth controller tests**

Run: `pnpm --filter @destak/api test -- env.spec.ts auth`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/config/env.ts apps/api/src/config/env.spec.ts apps/api/src/main.ts apps/api/src/app.module.ts apps/api/src/auth/auth.controller.ts apps/api/src/health/health.controller.ts
git commit -m "feat(api): validate production environment and cookies"
```

### Task 2: Server-enforced account status and provisional-password boundary

**Files:**
- Create: `apps/api/prisma/migrations/20261124200000_user_auth_version/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`
- Modify: `apps/api/src/auth/guards/jwt-auth.guard.ts`
- Create: `apps/api/src/auth/decorators/allow-provisional.decorator.ts`
- Modify: `apps/api/src/auth/auth.service.ts`
- Modify: `apps/api/src/auth/auth.controller.ts`
- Create: `apps/api/src/auth/guards/jwt-auth.guard.spec.ts`

**Interfaces:**
- `User.authVersion Int @default(0)`.
- JWT payload adds `ver: number`.
- `AuthenticatedUser` becomes `{ id: string; role: Role; mustChangePassword: boolean }`.
- `@AllowProvisional()` marks only `GET /auth/me` and `POST /auth/change-password` among JWT-protected routes.

- [ ] **Step 1: Write failing guard tests**

With a valid JWT, assert blocked/inactive user → 403; DB role different from token role → 403; `ver` mismatch → 401; `mustChangePassword=true` on `/admin/overview` → 403; same user on marked change-password/me routes → allowed; absent DB/user → 401.

- [ ] **Step 2: Verify guard tests fail**

Run: `pnpm --filter @destak/api test -- jwt-auth.guard.spec.ts`  
Expected: FAIL because the guard only verifies signature.

- [ ] **Step 3: Implement current-user authorization**

Inject Prisma and Reflector into the guard. Verify JWT, load the user by `sub`, compare `authVersion` with `ver`, current status and current role, and populate request user from the database. Apply the provisional-password route allowlist. Include `ver` whenever AuthService signs. Existing tokens without `ver` are rejected once, forcing re-login at rollout.

- [ ] **Step 4: Run guard and role tests**

Run: `pnpm --filter @destak/api test -- guards auth.service.spec.ts`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations/20261124200000_user_auth_version/migration.sql apps/api/src/auth/guards/jwt-auth.guard.ts apps/api/src/auth/guards/jwt-auth.guard.spec.ts apps/api/src/auth/decorators/allow-provisional.decorator.ts apps/api/src/auth/auth.service.ts apps/api/src/auth/auth.controller.ts
git commit -m "feat(auth): enforce account status and password changes"
```

### Task 3: Atomic refresh rotation and session invalidation after password change

**Files:**
- Modify: `apps/api/src/auth/auth.service.ts`
- Modify: `apps/api/src/auth/auth.service.spec.ts`
- Modify: `apps/web/src/routes/ChangePassword.tsx`
- Create: `apps/web/src/routes/ChangePassword.test.tsx`

**Interfaces:**
- Password changes increment `authVersion`, revoke all user sessions and require a fresh login.
- Refresh rotation consumes the old row with one conditional `updateMany`.

- [ ] **Step 1: Write failing lifecycle tests**

API: two parallel rotate calls yield one success and one 401; the loser revokes the family. Own change, admin reset and first access increment `authVersion` and revoke all active sessions. Web: successful change clears local auth and navigates to `/entrar` rather than restoring the old session.

- [ ] **Step 2: Verify lifecycle tests fail**

Run: `pnpm --filter @destak/api test -- auth.service.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/ChangePassword.test.tsx`  
Expected: FAIL on atomic rotation and post-change session behavior.

- [ ] **Step 3: Implement conditional rotation and logout semantics**

Consume the refresh row only when `revokedAt:null` and unexpired; if no row changed, treat it as invalid/reuse and revoke the family. Hash and persist the new session only after the old one was consumed. Password changes increment `authVersion` in the same transaction as hash update/session revocation. The web calls the existing logout cleanup and sends the user to login with a success message.

- [ ] **Step 4: Run auth suites**

Run: `pnpm --filter @destak/api test -- auth`  
Run: `pnpm --filter @destak/web test -- src/routes/ChangePassword.test.tsx src/lib`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/auth/auth.service.ts apps/api/src/auth/auth.service.spec.ts apps/web/src/routes/ChangePassword.tsx apps/web/src/routes/ChangePassword.test.tsx
git commit -m "fix(auth): rotate sessions atomically and revoke on password change"
```

### Task 4: Step-up confirmation for password links and constant-time checks

**Files:**
- Modify: `apps/api/src/admin/users.controller.ts`
- Modify: `apps/api/src/auth/auth.service.ts`
- Create: `apps/api/src/auth/password-link.spec.ts`
- Modify: `apps/api/src/payments/webhook.service.ts`
- Modify: `apps/web/src/routes/AdminAccess.tsx`
- Modify: `apps/web/src/routes/AdminStudents.tsx`
- Create: `apps/web/src/routes/AdminAccess.test.tsx`

**Interfaces:**
- `POST /admin/users/:id/password-link` body becomes `{ currentPassword: string }`.
- `createPasswordLink(userId, requesterId, currentPassword, ip)` verifies requester and audits the action.

- [ ] **Step 1: Write failing step-up/timing tests**

API rejects missing/wrong requester password, prevents a requester from using another user's password and records actor/target/IP on success. Login with nonexistent email invokes Argon2 `verify` against a dummy hash. Webhook token comparison handles different lengths without throwing and uses `timingSafeEqual`.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- password-link.spec.ts auth.service.spec.ts webhook.service.spec.ts`  
Expected: FAIL because link creation lacks step-up and comparisons are not constant-time.

- [ ] **Step 3: Implement secure operations**

Require DTO `currentPassword` with minimum 8. Verify the requester exactly as reset does, create the 24h token, revoke previous unused first-access tokens for that target and record an audit entry without the raw token. Compare webhook tokens as equal-length buffers with `timingSafeEqual`. Update both admin screens to collect the current admin password in a dedicated form; do not use `window.prompt` for passwords.

- [ ] **Step 4: Run affected API/web tests**

Run: `pnpm --filter @destak/api test -- auth webhook users`  
Run: `pnpm --filter @destak/web test -- src/routes/AdminAccess.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/admin/users.controller.ts apps/api/src/auth/auth.service.ts apps/api/src/auth/password-link.spec.ts apps/api/src/payments/webhook.service.ts apps/web/src/routes/AdminAccess.tsx apps/web/src/routes/AdminStudents.tsx apps/web/src/routes/AdminAccess.test.tsx
git commit -m "fix(admin): require step-up confirmation for password links"
```

### Task 5: Typed administrative settings and accountable WhatsApp actions

**Files:**
- Create: `apps/api/src/admin/settings/settings.validation.ts`
- Create: `apps/api/src/admin/settings/settings.validation.spec.ts`
- Modify: `apps/api/src/admin/settings/settings.controller.ts`
- Modify: `apps/api/src/notifications/whatsapp.controller.ts`
- Modify: `apps/api/src/notifications/whatsapp.controller.spec.ts`

**Interfaces:**
- Produces: `validateSettingValue(key: string, value: unknown): string | null` returning the normalized value or throwing `BadRequestException`.
- Every WhatsApp audit entry contains the current admin ID; settings store `updatedByUserId`.

- [ ] **Step 1: Write failing validation tests**

Assert valid BR WhatsApp normalizes to 12–13 digits with country code; invalid email/CNPJ/check digits/HTTP Instagram URL/oversized SEO are rejected; unknown body keys return 400 rather than being silently ignored; nullable optional values clear correctly. WhatsApp create/reconnect/delete audit uses the authenticated admin, never `null`.

- [ ] **Step 2: Verify settings tests fail**

Run: `pnpm --filter @destak/api test -- settings.validation.spec.ts whatsapp.controller.spec.ts`  
Expected: FAIL on validation and actor attribution.

- [ ] **Step 3: Implement per-key validation and audit context**

Use explicit validators: email syntax; CNPJ check digits; HTTPS URL; `seo.title` 1–70; `seo.description` 1–170; templates <=500; optional legal/institution fields with their documented limits. Normalize phone values before persistence. Inject `CurrentUser` into every WhatsApp mutation and pass its ID to settings/audit.

- [ ] **Step 4: Run package-wide verification**

Run: `pnpm --filter @destak/api test`  
Run: `pnpm --filter @destak/web test`  
Run: `pnpm typecheck && pnpm lint`  
Expected: all tests PASS and no type/lint errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/admin/settings apps/api/src/notifications/whatsapp.controller.ts apps/api/src/notifications/whatsapp.controller.spec.ts
git commit -m "fix(admin): validate settings and audit WhatsApp actors"
```
