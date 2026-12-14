# Cursor Design System Migration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o design system "Hungry Tiger" pelo "Cursor — warm parchment editorial" (DESIGN-fix.md / mockup aprovado `docs/mockups/cursor.html`) em todo o `apps/web`, com dark mode, sem quebrar rotas, testes ou deploy entre commits.

**Architecture:** Migração por tokens: os nomes de classe existentes (`bg-rust`, `text-gold`...) são mantidos compilando via alias-map no `@theme` do Tailwind v4 enquanto cada arquivo é migrado para tokens semânticos novos; camada global de tipografia/radius corrige o "espírito" imediatamente; primitives reescritos uma vez em `ui.tsx` e propagados pelas páginas.

**Tech Stack:** React 19, TypeScript strict, Vite, Tailwind CSS v4 (`@theme`), Vitest/testing-library (specs existentes), pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-10-cursor-design-migration-design.md` + referência visual `docs/mockups/cursor.html` + paleta/tokens `docs/DESIGN-fix.md`.

## Global Constraints

- Tokens exatos (light): parchment `#f7f7f4`, bone `#f2f1ed`, linen `#e6e5e0`, stone `#cdcdc9`, mist `#a1a19f`, driftwood `#84847e`, ash `#7a7974`, ink `#26251e`, ember `#f54e00`, amber `#c08532`, forest `#34785c`, verdant `#1f8a65`, crimson `#cf2d56`.
- Tokens exatos (dark): parchment `#1a1a18`, bone `#26251e`, linen `#2d2c26`, stone `#3d3c36`, mist `#84847e`, driftwood `#a1a19f`, ash `#cdcdc9`, ink `#f7f7f4`, ember `#f54e00`, amber `#d4a574`, forest `#4db87c`, verdant `#34d4a0`, crimson `#e87a9a`.
- Fontes: Inter 400/500 (UI/headings), JetBrains Mono 400/500 (labels/metadata/code), Georgia serif stack local (prosa). Antonio removido.
- Radius: 4px universal; 8px modais; pill só em trust-logos/chips decorativos do mockup.
- Headlines weight ≤ 500; uppercase eliminado de headings/botões (eyebrows mono podem manter).
- Ember nunca como background de botão/surface.
- Nenhum literal de cor novo em JSX — sempre token/class.
- Larguras da sidebar admin preservadas: `w-[72px]` colapsada / `w-[248px]` expandida (testes pinam).
- Branch dedicada: `feat/cursor-design`. Commits pequenos por tarefa. Ao final de cada tarefa: `pnpm --filter @destak/web test` e `pnpm -w build` verdes.
- Textos visíveis usados nos testes devem ser preservados (ex.: "Entrar", "Definir senha", labels de campos).

## Review Focus

- Contraste texto/fundo nos estados legacy durante a bridge (ex.: antigo `text-clove` sobre `bg-gold` → on-accent) — esperar AA ≥ 4.5:1 em todos os pares mapeados.
- Dark mode em superfícies que eram escuras no tema antigo (`bg-clove`, `bg-spice`) — esperar virarem bone/linen claras-relativas, nunca pretas puras.
- Elementos posicionados sobre imagem do Hero/SocialProof (badges, overlays) — esperar legibilidade com scrim, não com fill sólido do tema antigo.
- Inputs nativos (date/select/checkbox) no dark — esperar `color-scheme: dark` para controles do SO acompanharem.
- Foco visível (`:focus-visible`) após troca de paleta — esperar outline ink 2px em todas as rotas, inclusive admin.

---

### Task 0: Baseline verde + remoção dos artefatos da tentativa Vercel

**Files:**
- Delete: `apps/web/src/routes/Mockup.tsx`, `apps/web/src/routes/MockupCursor.tsx`, `apps/web/src/components/ui-cursor.tsx`, `apps/web/src/components/layout-cursor.tsx`, `apps/web/src/styles/theme-cursor.css`
- Modify: `apps/web/src/App.tsx` (remover imports/rotas `/mockup*`), `apps/web/index.html` (reverter preloads/fonts para baseline antes das edições Vercel)

**Interfaces:**
- Produces: árvore `apps/web` compilando sem arquivos órfãos; rota `/mockup*` inexistente.

- [ ] **Step 1: Confirmar baseline atual quebrado**
Run: `pnpm --filter @destak/web exec tsc --noEmit`
Expected: erros em `MockupCursor.tsx` (JSX truncado) e/ou `layout-cursor.tsx` (`ReactNode` não importado). Anotar.

- [ ] **Step 2: Apagar os 5 arquivos e limpar App.tsx/index.html**
Remover `import { Mockup }...`, `import { MockupCursor }...`, `<Route path="/mockup".../>`, `<Route path="/mockup-cursor".../>`; em `index.html` remover os 3 `<link rel="preload" as="font">` gstatic e restaurar `theme-color` único `#f7f7f4` (novo valor já, sem media ainda).

- [ ] **Step 3: Verificar verde**
Run: `pnpm --filter @destak/web exec tsc --noEmit && pnpm --filter @destak/web test`
Expected: 0 erros TS; todos os suites passam.

- [ ] **Step 4: Commit**
`git add -A && git commit -m "chore(web): remove broken vercel-style mockup artifacts"`

---

### Task 1: Tokens Cursor (light+dark) + fontes + bridge de aliases + ThemeToggle

**Files:**
- Modify: `apps/web/src/styles/theme.css` (reescrito), `apps/web/index.html` (fonts link + theme-color duplo), `apps/web/src/main.tsx` (bootstrap de tema), `apps/web/src/components/ui.tsx` (ThemeToggle exportado), `apps/web/src/components/layout.tsx` (toggle no Header)
- Create: `apps/web/src/lib/theme.ts` (`getStoredTheme`, `applyTheme`, `initTheme`, `toggleTheme`, evento cross-tab)
- Test: `apps/web/src/lib/theme.test.ts`

**Interfaces:**
- Produces: `lib/theme.ts` → `initTheme(): void`, `toggleTheme(): "light" | "dark"`, `currentTheme(): "light" | "dark"`; componente `<ThemeToggle />`; tokens `--color-parchment|bone|linen|stone|mist|driftwood|ash|ink|ember|amber|forest|verdant|crimson` + aliases legados `--color-gold/rust/spice/clove/cardamom/saffron/chili` definidos no mesmo `@theme`; `--font-display` = Inter, `--font-ui` = Inter, `--font-serif` = Georgia stack, `--font-mono` = JetBrains Mono.

- [ ] **Step 1: Escrever teste falho de theme.ts**
```ts
// theme.test.ts — persistência + atributo
it("aplica data-theme e persiste no localStorage", () => { ... toggleTheme(); expect(document.documentElement.dataset.theme).toBe("dark"); ... });
it("restaura do storage e escuta sync cross-tab", () => { ... });
```
Run: `pnpm --filter @destak/web test theme` → FAIL (módulo não existe).

- [ ] **Step 2: Implementar `lib/theme.ts`** conforme interfaces acima (localStorage key `destak.theme`; listener `storage`).

- [ ] **Step 3: Reescrever `theme.css`**: bloco `@theme` com 13 tokens novos + 7 aliases legados (valores da tabela D1 do spec), `[data-theme="dark"]` sobrescrevendo ambos os conjuntos, `color-scheme: light dark`, body bg parchment/ink, focus-visible ink, camada global D2 (`h1..h4 { font-weight:400; text-transform:none; letter-spacing progressivo }`), radius card 4px.

- [ ] **Step 4: Fonts**: um `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=JetBrains+Mono:wght@400;500&display=swap">`; remover Antonio; `initTheme()` chamado em `main.tsx` antes do render.

- [ ] **Step 5: `<ThemeToggle />`** (botão ☀️/🌙 aria-label pt-BR) no Header público.

- [ ] **Step 6: Verde + smoke**: `tsc --noEmit`, `test`, dev server: site inteiro recolorido (bridge) e toggle funcional.

- [ ] **Step 7: Commit** `feat(web): cursor tokens, fonts, dark mode bridge`

---

### Task 2: Primitives (`ui.tsx`) no padrão do mockup

**Files:**
- Modify: `apps/web/src/components/ui.tsx` (Pill→Button semantics, Badge, Card, SectionHeading, Divider; adicionar Input/Textarea/Select/Tabs/Toast/WindowFrame/TrustStrip)
- Test: `apps/web/src/components/ui.test.tsx` (comportamento mínimo: variants aplicam classes canônicas; WindowFrame renderiza título/tabs)

**Interfaces:**
- Produces:
  - `Button({ variant: "primary"|"secondary"|"ghost"|"amber"|"forest"|"danger", size: "sm"|"md"|"lg", loading?, block? })` — substitui `Pill` (manter `Pill` como wrapper deprecated apontando p/ Button para não quebrar imports até Task 6).
  - `Badge({ tone: "default"|"success"|"warning"|"error"|"amber"|"forest", size? })`
  - `Card({ elevated?: boolean, hoverable?: boolean })` — bg bone/linen, border stone, shadow warm, radius 4px.
  - `Field/Input/Textarea/Select` com label/error/hint (classe `.input` do mockup).
  - `Tabs({ items, value, onChange })`, `Toast({ tone, title, children })`, `WindowFrame({ title, tabs?, children })`, `TrustStrip({ logos })`.
  - Classes canônicas usadas: `rounded-[4px]`, tokens novos (nunca aliases).

- [ ] **Step 1: Teste falho** cobrindo Button variants + WindowFrame title/tabs. Run → FAIL.
- [ ] **Step 2: Implementar** copiando gramática de classes de `docs/mockups/cursor.html`.
- [ ] **Step 3: Verde** (`test ui`) + commit `feat(web): cursor primitives`.

---

### Task 3: Layout chrome (Header/Footer/WhatsAppFab/AreaShell)

**Files:**
- Modify: `apps/web/src/components/layout.tsx`, `apps/web/src/routes/AreaShell.tsx`
- Test: ajustar `apps/web/src/routes/AreaShell.test.tsx` apenas se seletores mudarem (larguras preservadas — esperado: sem mudança)

**Interfaces:**
- Consumes: Button/Badge/ThemeToggle (Tasks 1–2).
- Produces: Header sticky transparente→blur ao scroll (classe `.site-header.scrolled` via IntersectionObserver/scrollY), nav 14px/500 opacity .6→1, footer grid 4 colunas canvas, FAB ink com hover bone, sidebar admin bone/linen com active forest.

- [ ] **Step 1: Reescrever layout.tsx** (tokens novos, sem uppercase em brand, divider stone, toggle presente).
- [ ] **Step 2: AreaShell**: sidebar `bg-bone border-stone`, item ativo `text-forest`, header da página `border-stone`, chips Badge novo. Manter `w-[72px]/w-[248px]`.
- [ ] **Step 3: Rodar** `pnpm --filter @destak/web test AreaShell` → PASS sem editar asserts.
- [ ] **Step 4: Smoke dev** landing+admin light/dark. Commit `feat(web): cursor chrome`.

---

### Task 4: Landing sections

**Files:**
- Modify: `apps/web/src/sections/Hero.tsx`, `Blocks.tsx`, `Plans.tsx`, `SocialProof.tsx`, `Faq.tsx`, `Carousel.tsx`

**Interfaces:** Consumes primitives; produz mesmas props/exportações (sem mudança de contrato).

- [ ] **Step 1: Hero** — eyebrow mono ash, h1 display Inter 400 tracking -0.03em (linha 2 `-webkit-text-stroke` ink), CTA primary+secondary, micro-line mist, imagem em card bone radius 4px; remover stroke gold.
- [ ] **Step 2: Blocks (TrustBand/Services/HowItWorks/Contact/FinalCta)** — cards bone, números stats display ink, listras `border-stone` (trocar dotted gold), FinalCta section bone com headline display.
- [ ] **Step 3: Plans** — Card novo, price display, includes com ✓ forest, badge destaque forest, CTAs Button.
- [ ] **Step 4: SocialProof/Faq/Carousel** — quotes serif, details com border-stone, seta ash; carousel controls ghost.
- [ ] **Step 5: Verde + smoke mobile/desktop light/dark.** Commit `feat(web): cursor landing`.

---

### Task 5: Páginas públicas

**Files:**
- Modify: `Login.tsx`, `FirstAccess.tsx`, `ChangePassword.tsx`, `Checkout.tsx`, `PaymentStatus.tsx`, `StaticPage.tsx`, `LegalPages.tsx`, `NotFound.tsx`

- [ ] **Step 1: Auth trio** — card bone bordered, inputs Field, botão primary block, links ember; preservar textos "Entrar"/"Definir senha" (testes usam).
- [ ] **Step 2: Checkout** — fieldClass() → classe `.input`; método buttons viram segmented Tabs-like (selected: border ink + bg linen); aside resumo bone; consent checkbox accent ink.
- [ ] **Step 3: PaymentStatus** — status badges tones novos; painel PIX em card elevated; QR area preserved.
- [ ] **Step 4: Static/Legal/NotFound** — headings display/lg normal-case, prose serif para corpo legal.
- [ ] **Step 5: Rodar specs** `Login Checkout PaymentStatus ChangePassword FirstAccess` → PASS. Commit `feat(web): cursor public pages`.

---

### Task 6: Áreas autenticadas + Admin (12 rotas)

**Files:**
- Modify: `StudentArea.tsx`, `InstructorArea.tsx`, `AdminArea.tsx`, `AdminPlans.tsx`, `AdminStudents.tsx`, `AdminStudentDetail.tsx`, `AdminLessons.tsx`, `AdminInstructors.tsx`, `AdminCharges.tsx`, `AdminNotifications.tsx`, `AdminContent.tsx`, `AdminSettings.tsx`, `AdminAccess.tsx`, `AdminProof.tsx`

- [ ] **Step 1: Aluno/Instrutor** — progress bars track stone/fill forest, cards bone, overlay modal `bg-ink/40 backdrop-blur` + panel bone radius 8px.
- [ ] **Step 2: Admin bulk** — aplicar padrões: table-wrap (thead linen, td name serif, cpf mono), Badge tones (Ativo forest/Pendente amber/Concluído default), botões Button, forms Field; remover `accent-[var(--color-gold)]` → `accent-ink`; danger confirm crimson.
- [ ] **Step 3: Specs web** completas → PASS. Commit `feat(web): cursor auth + admin`.

---

### Task 7: Remoção da bridge + anti-regressão + validação final

**Files:**
- Modify: `theme.css` (deletar aliases), qualquer arquivo residual que ainda use alias
- Create: `apps/web/scripts/check-legacy-tokens.mjs` (grep dos 7 nomes; exit 1 se encontrados) + script npm `check:design`

- [ ] **Step 1:** `node scripts/check-legacy-tokens.mjs` → lista resíduos; corrigir um a um.
- [ ] **Step 2:** Remover aliases do `@theme`; `tsc --noEmit` + `test` + `pnpm -w build` → verdes.
- [ ] **Step 3:** Checklist manual por rota (light+dark): `/`, `/entrar`, `/comprar/:planId`, `/pagamento/:token`, `/aluno`, `/instrutor`, `/admin/*` — conferir contra `docs/mockups/cursor.html`.
- [ ] **Step 4:** `node scripts/prova-deploy.mjs` → 0 FALHAS. Commit `refactor(web)!: drop legacy color aliases`.

---

## Self-review notes

- Cobertura do spec: D1→T1/T7, D2→T1, D3→T1, D4→T1, D5→T0, D6→T2/T3/T5/T6. ✔
- Tipos consistentes: `Button` variants idênticas T2↔usos T3–T6; `initTheme/toggleTheme` T1↔chrome T3. ✔
- Proporção: 8 tarefas, cada uma com ciclo test/commit próprio. ✔
