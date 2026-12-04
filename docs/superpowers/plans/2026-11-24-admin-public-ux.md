# Admin and Public UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir informações erradas, tornar publicações visíveis sem rebuild manual e criar fluxos administrativos resilientes e acessíveis.

**Architecture:** Correções pequenas vêm primeiro; uma camada stale-while-revalidate atualiza o snapshot pré-renderizado sem reiniciar autenticação. Recursos de dados, diálogos, feedback e paginação usam componentes compartilhados em vez de padrões duplicados por tela.

**Tech Stack:** React 19, React Router 7, Tailwind 4, NestJS/Prisma, Vitest, Testing Library, Playwright (aceite no Pacote D).

**Spec:** `docs/superpowers/specs/2026-11-24-production-readiness-design.md` (Pacote C).

## Global Constraints

- Preservar o tema Hungry Tiger; mudança para `DESIGN2.md` não pertence a este plano.
- Não alterar layout além das necessidades de correção/acessibilidade sem mockup aprovado.
- Não limpar formulário antes de sucesso nem mostrar lista vazia como se fosse erro de rede.
- Manter conteúdo inicial pré-renderizado para SEO e atualizar a tela por API após hidratar.

## Review Focus

- Admin nunca deve receber uma prévia de exclusão calculada com dados de outra conta (Task 1, Step 1).
- Resposta antiga de busca não pode sobrescrever uma busca mais recente (Task 6, Step 1).
- Falha somente em pagamentos não pode esconder aulas/resumo já carregados (Task 4, Step 1).
- Gaveta/modal fechados não podem receber foco; Escape devolve foco ao gatilho (Task 5, Step 1).
- Revalidação de conteúdo não pode apagar sessão nem causar loop de render (Task 3, Step 1).

---

### Task 1: Truthful student removal preview and removed-row state

**Files:**
- Modify: `apps/api/src/admin/students/students.service.ts`
- Modify: `apps/api/src/admin/students/students.controller.ts`
- Modify: `apps/api/src/admin/students/students.remove.spec.ts`
- Modify: `apps/web/src/routes/AdminStudentDetail.tsx`
- Create: `apps/web/src/routes/AdminStudentDetail.test.tsx`
- Modify: `apps/web/src/routes/AdminStudents.tsx`

**Interfaces:**
- Produces `GET /admin/students/:id/removal-preview` → `{ chargeCount: number; mode: "anonymized" | "deleted"; fiscalRetentionYears: number | null }`.
- Student list rows include `deletedAt: string | null`.

- [ ] **Step 1: Write failing preview/list tests**

API: zero charges returns `{mode:"deleted",fiscalRetentionYears:null}`; two charges returns `{mode:"anonymized",fiscalRetentionYears:5,chargeCount:2}`; list JSON includes `deletedAt`. Web: admin opening the dialog calls the preview endpoint, never `/me/charges`, and displays anonymization for two charges; a preview failure leaves confirmation disabled instead of claiming permanent deletion.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/api test -- students.remove.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/AdminStudentDetail.test.tsx`  
Expected: FAIL on endpoint/preview and missing `deletedAt`.

- [ ] **Step 3: Implement authoritative preview and rendering**

Extract a read-only preview method using the same charge count as `remove()`, but do not duplicate deletion logic. Render the mode returned by the server and show retry on preview error. Include `deletedAt` in list mapping and verify removed rows show the date/chip only when the field exists.

- [ ] **Step 4: Run student API/web tests**

Run: `pnpm --filter @destak/api test -- students`  
Run: `pnpm --filter @destak/web test -- src/routes/AdminStudentDetail.test.tsx src/routes/AreaShell.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/admin/students apps/web/src/routes/AdminStudentDetail.tsx apps/web/src/routes/AdminStudentDetail.test.tsx apps/web/src/routes/AdminStudents.tsx
git commit -m "fix(students): show authoritative removal preview"
```

### Task 2: Plan highlight and public label regressions

**Files:**
- Create: `apps/api/prisma/migrations/20261124210000_plan_highlight/migration.sql`
- Modify: `apps/api/prisma/schema.prisma`
- Modify: `apps/api/src/admin/plans/plans.dto.ts`
- Modify: `apps/api/src/admin/plans/plans.service.ts`
- Create: `apps/api/src/admin/plans/plans.highlight.spec.ts`
- Modify: `apps/api/src/public/public.service.ts`
- Modify: `apps/web/src/routes/AdminPlans.tsx`
- Modify: `apps/web/src/routes/PaymentStatus.tsx`
- Create: `apps/web/src/routes/PaymentStatus.test.tsx`
- Create: `apps/web/src/routes/StudentArea.test.tsx`
- Modify: `apps/web/src/routes/StudentArea.tsx`

**Interfaces:**
- `Plan.highlight Boolean @default(false)` appears in admin/public plan DTOs.
- PostgreSQL partial unique index permits at most one row with `highlight=true`.
- Payment method label map includes `PIX`, `BOLETO`, `CREDIT_CARD`.

- [ ] **Step 1: Write failing highlight/label tests**

API: highlighting plan B clears plan A inside one transaction and public plans expose the persisted flag. Web: `CREDIT_CARD` displays `Cartão`; absences render `2 falta(s)`, never `{summary.counts.absent}`; highlighted plan uses the existing Destaque badge/CTA.

- [ ] **Step 2: Verify regressions fail**

Run: `pnpm --filter @destak/api test -- plans.highlight.spec.ts`  
Run: `pnpm --filter @destak/web test -- src/routes/PaymentStatus.test.tsx src/routes/StudentArea.test.tsx`  
Expected: FAIL on highlight persistence and the two labels.

- [ ] **Step 3: Implement highlight transaction and labels**

Add `highlight` to schema/DTO/selects/admin card. In create/update with `highlight=true`, clear all other highlights in the same transaction; the partial unique index is the final race guard. Fix public method mapping and absence interpolation without changing unrelated layout.

- [ ] **Step 4: Run affected suites**

Run: `pnpm --filter @destak/api test -- plans public`  
Run: `pnpm --filter @destak/web test -- src/routes/PaymentStatus.test.tsx src/routes/StudentArea.test.tsx src/App.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma apps/api/src/admin/plans apps/api/src/public/public.service.ts apps/web/src/routes/AdminPlans.tsx apps/web/src/routes/PaymentStatus.tsx apps/web/src/routes/PaymentStatus.test.tsx apps/web/src/routes/StudentArea.tsx apps/web/src/routes/StudentArea.test.tsx
git commit -m "fix(plans): persist highlight and correct public labels"
```

### Task 3: Stale-while-revalidate public content

**Files:**
- Create: `apps/web/src/lib/public-content.ts`
- Create: `apps/web/src/lib/public-content.test.ts`
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/App.test.tsx`
- Modify: `apps/web/src/routes/AdminPlans.tsx`
- Modify: `apps/web/src/routes/AdminContent.tsx`
- Modify: `apps/web/src/routes/AdminSettings.tsx`
- Modify: `apps/web/src/routes/AdminProof.tsx`

**Interfaces:**
- Produces `loadPublicContent(): Promise<LandingContentPayload>` calling content/plans/carousels/settings in parallel.
- Produces browser event `destak:content-changed`.
- Shell owns `contentRevision` state; `AuthProvider` remains mounted across revisions.

- [ ] **Step 1: Write failing revalidation tests**

Start with prerendered plan A, then mock API plan B and settings with a new phone. Assert the UI updates without `window.location.reload`, no extra AuthProvider initialization occurs, a failed refresh keeps the previous content, and the custom event triggers one new fetch.

- [ ] **Step 2: Verify revalidation tests fail**

Run: `pnpm --filter @destak/web test -- src/lib/public-content.test.ts src/App.test.tsx`  
Expected: FAIL because content is only read from the build snapshot.

- [ ] **Step 3: Implement post-hydration refresh**

After mount, load all four endpoints; only when all succeed, call `applyContent(payload)` and increment `contentRevision`. Revalidate on window focus and `destak:content-changed`, guarding against overlapping calls/unmounted updates. Dispatch that event after successful plan/content/settings/carousel publication. Do not put a changing React key on AuthProvider or Shell.

- [ ] **Step 4: Run public content tests**

Run: `pnpm --filter @destak/web test -- src/lib/public-content.test.ts src/App.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/public-content.ts apps/web/src/lib/public-content.test.ts apps/web/src/App.tsx apps/web/src/App.test.tsx apps/web/src/routes/AdminPlans.tsx apps/web/src/routes/AdminContent.tsx apps/web/src/routes/AdminSettings.tsx apps/web/src/routes/AdminProof.tsx
git commit -m "feat(web): revalidate public content after publication"
```

### Task 4: Independent resources and non-destructive forms

**Files:**
- Create: `apps/web/src/lib/use-api-resource.ts`
- Create: `apps/web/src/lib/use-api-resource.test.ts`
- Modify: `apps/web/src/routes/StudentArea.tsx`
- Modify: `apps/web/src/routes/StudentArea.test.tsx`
- Modify: `apps/web/src/routes/AdminCharges.tsx`
- Modify: `apps/web/src/routes/AdminPlans.tsx`
- Modify: `apps/web/src/routes/Checkout.tsx`
- Modify: `apps/web/src/routes/Checkout.test.tsx`

**Interfaces:**
- Produces `useApiResource<T>(loader: () => Promise<T>, deps: unknown[])` → `{ data, error, loading, reload }`.
- Forms reset only after confirmed success; field errors use stable IDs and `aria-describedby`.

- [ ] **Step 1: Write failing resource/form tests**

Reject charges while summary/lessons resolve: summary and lessons stay visible and payments alone show error + retry. Reject AdminCharges creation: amount/description/student remain and form is not reset. Checkout invalid CPF focuses that field; server rejection preserves every value.

- [ ] **Step 2: Verify tests fail**

Run: `pnpm --filter @destak/web test -- src/lib/use-api-resource.test.ts src/routes/StudentArea.test.tsx src/routes/Checkout.test.tsx`  
Expected: FAIL on all-or-nothing loading and destructive resets.

- [ ] **Step 3: Implement resource hook and form behavior**

Use independent resource instances for summary, lessons and charges. Keep previous data during reload, ignore stale responses and expose retry per resource. Move form reset into the success branch. Add localized CPF/phone/email validation and field-level error associations; retain the general API error for non-field failures.

- [ ] **Step 4: Run affected web tests**

Run: `pnpm --filter @destak/web test -- src/lib/use-api-resource.test.ts src/routes/StudentArea.test.tsx src/routes/Checkout.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/use-api-resource.ts apps/web/src/lib/use-api-resource.test.ts apps/web/src/routes/StudentArea.tsx apps/web/src/routes/StudentArea.test.tsx apps/web/src/routes/AdminCharges.tsx apps/web/src/routes/AdminPlans.tsx apps/web/src/routes/Checkout.tsx apps/web/src/routes/Checkout.test.tsx
git commit -m "fix(web): isolate loading failures and preserve form input"
```

### Task 5: Accessible dialog, drawer and consistent feedback

**Files:**
- Create: `apps/web/src/components/Dialog.tsx`
- Create: `apps/web/src/components/Dialog.test.tsx`
- Create: `apps/web/src/components/Toast.tsx`
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/routes/AreaShell.tsx`
- Modify: `apps/web/src/routes/AreaShell.test.tsx`
- Modify: `apps/web/src/routes/AdminStudentDetail.tsx`
- Modify: `apps/web/src/routes/AdminCharges.tsx`
- Modify: `apps/web/src/styles/theme.css`

**Interfaces:**
- Produces `<Dialog open title description onClose initialFocusRef>`.
- Produces `ToastProvider/useToast()` with `success(message)` and `error(message)`.
- Closed mobile drawer is `inert`; open drawer/dialog traps focus and closes on Escape.

- [ ] **Step 1: Write failing keyboard tests**

Open dialog, tab beyond last control and verify wrap to first; Shift+Tab wraps back; Escape closes and focus returns to trigger; closed drawer contains no tabbable controls; background cannot be activated while open. Toast uses `role=status` and error uses `role=alert`.

- [ ] **Step 2: Verify keyboard tests fail**

Run: `pnpm --filter @destak/web test -- src/components/Dialog.test.tsx src/routes/AreaShell.test.tsx`  
Expected: FAIL on focus trap/inert/Escape.

- [ ] **Step 3: Implement shared primitives and migrate actions**

Use a portal and a shared focus-management hook. Lock body scroll, restore prior overflow/focus and label the dialog by its title. Apply the same hook to the drawer and set `inert` when closed. Mount `ToastProvider` in `App.tsx` around the existing shell without remounting `AuthProvider`. Replace `window.confirm`/`window.prompt` in charges with Dialog; show toasts for success, inline errors for failures. Add a skip link to `#conteudo` and minimum 44px mobile targets in shared controls.

- [ ] **Step 4: Run interaction tests**

Run: `pnpm --filter @destak/web test -- src/components/Dialog.test.tsx src/routes/AreaShell.test.tsx src/routes/AdminStudentDetail.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/Dialog.tsx apps/web/src/components/Dialog.test.tsx apps/web/src/components/Toast.tsx apps/web/src/App.tsx apps/web/src/routes/AreaShell.tsx apps/web/src/routes/AreaShell.test.tsx apps/web/src/routes/AdminStudentDetail.tsx apps/web/src/routes/AdminCharges.tsx apps/web/src/styles/theme.css
git commit -m "feat(web): make admin dialogs and navigation accessible"
```

### Task 6: Server pagination, filters and race-safe responsive lists

**Files:**
- Create: `apps/api/src/admin/pagination.ts`
- Modify: `apps/api/src/admin/students/students.controller.ts`
- Modify: `apps/api/src/admin/students/students.service.ts`
- Modify: `apps/api/src/admin/charges/charges.controller.ts`
- Modify: `apps/api/src/admin/charges/charges.service.ts`
- Modify: `apps/api/src/admin/lessons/lessons.controller.ts`
- Modify: `apps/api/src/admin/lessons/lessons.service.ts`
- Modify: `apps/api/src/notifications/notifications.controller.ts`
- Modify: `apps/api/src/notifications/notifications.service.ts`
- Create: `apps/web/src/components/Pagination.tsx`
- Modify: `apps/web/src/routes/AdminStudents.tsx`
- Modify: `apps/web/src/routes/AdminCharges.tsx`
- Modify: `apps/web/src/routes/AdminLessons.tsx`
- Modify: `apps/web/src/routes/AdminNotifications.tsx`
- Create: `apps/web/src/routes/AdminStudents.test.tsx`

**Interfaces:**
- List responses become `{ items: T[]; total: number; page: number; pageSize: number }` with `pageSize=25` default/max 100.
- Produces `GET /admin/students/options` → `{ id: string; name: string }[]` for selectors.
- Charges accept `status/method/from/to/q`; lessons accept `status/from/to`; notifications accept `status/template`; all accept page/pageSize.

- [ ] **Step 1: Write failing pagination/race tests**

API: page 2 uses `skip=25,take=25` and `$transaction` returns items+total; invalid filters return 400; removed students stay excluded unless requested. Web: delayed response for “Ana” cannot overwrite later “Bruno”; changing filters resets page to 1; mobile renders the same actions as desktop.

- [ ] **Step 2: Verify pagination tests fail**

Run: `pnpm --filter @destak/api test -- students charges lessons notifications`  
Run: `pnpm --filter @destak/web test -- src/routes/AdminStudents.test.tsx`  
Expected: FAIL because endpoints return capped arrays and searches have no cancellation.

- [ ] **Step 3: Implement paginated contracts and consumers**

Validate query DTOs and execute findMany/count in one transaction. Add lightweight options endpoint and switch charge creation to it. Store filters/page in `useSearchParams`; debounce text search 300ms, abort obsolete requests and ignore late responses. Render desktop table and semantic mobile cards from the same item renderer; expose next/previous and total count.

- [ ] **Step 4: Run full package verification**

Run: `pnpm --filter @destak/api test`  
Run: `pnpm --filter @destak/web test`  
Run: `pnpm typecheck && pnpm lint`  
Expected: all tests PASS and no type/lint errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/admin apps/api/src/notifications apps/web/src/components/Pagination.tsx apps/web/src/routes/AdminStudents.tsx apps/web/src/routes/AdminStudents.test.tsx apps/web/src/routes/AdminCharges.tsx apps/web/src/routes/AdminLessons.tsx apps/web/src/routes/AdminNotifications.tsx
git commit -m "feat(admin): add paginated filtered responsive lists"
```
