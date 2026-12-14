# SDD ledger — plan: docs/superpowers/plans/2026-12-10-cursor-design-migration.md

Modo de execução: INLINE, sem commits e sem branch nova (ordem explícita do humano em 2026-12-10).
Ruling: sem commits — o humano decidirá o destino das mudanças; o ledger registra progresso por arquivo, não por commit.
Ruling: shell indisponível (pwsh ENOENT) — testes/tsc serão pedidos ao usuário ao final de blocos; gates de "watch test fail" adaptados para análise estática + run posterior pelo usuário.
BASE (pré-mudanças): working tree = fix/whatsapp-outbox com Fases 1-6 aplicadas.

Task 0: complete (sem commit — ordem do humano). App.tsx limpo; Mockup/MockupCursor/ui-cursor/layout-cursor/theme-cursor.css zerados com marcador delete-me-please (shell indisponível → apagar fisicamente).
Task 1: complete (sem commit). theme.css reescrito (tokens canônicos + bridge aliases D1, dark via [data-theme], camada tipográfica D2); lib/theme.ts + theme.test.ts criados (4 casos); main.tsx sem Antonio, inter 500, initTheme() pré-render; index.html revertido; ThemeToggle em ui.tsx.
Task 2: complete (sem commit). ui.tsx reescrita: Button(6 variants), Pill deprecated wrapper, Badge(6 tons), Card(elevated/hoverable), SectionHeading, Divider stone, Field/Input/Textarea/Select, Tabs, Toast, WindowFrame, TrustStrip, ThemeToggle. Classes canônicas apenas.
Task 3: complete (sem commit). layout.tsx (header sticky transparente→blur+stone ao scroll, brand sem uppercase, nav 14px/500 opacity .6→1, ThemeToggle, footer grid 4 col bone/parchment, FAB ink) e AreaShell.tsx (sidebar bone/linen, ativo forest, badge crimson, chips Badge, drawer backdrop-blur, PlaceholderCard bone; w-[72px]/w-[248px] preservados). App.tsx shell → bg-parchment text-ink.
Ruling: fontes via @fontsource (bundle offline) em vez de Google Fonts link — o projeto já usava @fontsource e Railway não precisa de rede p/ fontes; antonio removido, inter 400/500 mantido; JetBrains Mono NÃO instalado → fallback ui-monospace/Menlo até `pnpm add -D @fontsource/jetbrainsmono` (pedido ao usuário no final). Custo se errado: mono renderiza SFMono/Menlo (visualmente próximo).
Task 4: complete (sem commit). Hero (display clamp 96px peso 400 tracking -0.03em, stroke ink, eyebrow ember dot + mono ash, CTAs primary/secondary, imagem bone+shadow), Blocks (TrustBand bone/stone grid gap-px, Services Card hoverable, HowItWorks cards bone com nº mono stone, Contact Card elevated Button, FinalCta bone + Badge forest), Plans (Card hoverable, price display medium, ✓ forest, CTA w-full), Faq (border-stone, summary medium normal-case, + rotate ash), SocialProof (placeholder linen dashed, vídeo chip parchment, quote font-serif, caption mist), Carousel (botões radius 4px stone, dots ink).
Task 5: complete (sem commit). Login (card bone shadow, labels mono ash, inputs parchement/stone focus ink ring, status forest, erro crimson, submit ink), FirstAccess e ChangePassword idem (textos "Definir senha"/"Salvar" preservados), Checkout (fieldClass → padrão .input, labels mono ash via replace_all, método segmented radius 4px selected border-ink bg-linen, consent card bone accent ink, aside bone+shadow, price display medium, ✓ forest), PaymentStatus (eyebrow mono, h1 clamp tracking -0.03, painel bone+shadow, pix textarea mono, botões ink, sucesso forest tint, expirado crimson tint), StaticPage (legal em serif driftwood, dash ember), NotFound (Button primary lg).
Task 7: complete (sem commit). Pill removido de ui.tsx (único uso StaticPage → Button); aliases legados (--color-gold/rust/spice/clove/cardamom/saffron/chili) deletados do @theme light e dark; resíduos finais limpos (accent gold→ink InstructorArea, bg-chili→bg-crimson AdminArea); scripts/check-legacy-tokens.mjs criado + script npm "check:design"; grep global classes/vars/hex antigos = ZERO matches em src/. Verificação por arquivo confirmada (393 usos dos tokens novos).

Pendências para o usuário (shell indisponível):
1. Apagar fisicamente os 5 arquivos órfãos marcados delete-me-please: apps/web/src/routes/Mockup.tsx, routes/MockupCursor.tsx, components/ui-cursor.tsx, components/layout-cursor.tsx, styles/theme-cursor.css.
2. Opcional: pnpm add -D @fontsource/jetbrainsmono + importar 400/500 em main.tsx (senão mono usa fallback ui-monospace/Menlo).
3. Validação: pnpm --filter @destak/web exec tsc --noEmit -p tsconfig.json · pnpm --filter @destak/web test · node apps/web/scripts/check-legacy-tokens.mjs · pnpm -w build · pnpm --filter @destak/api test.
4. Smoke visual (dev server): /, /entrar, /comprar/:planId, /pagamento/:token, /aluno, /instrutor, /admin* — light+dark no toggle.
Final review: self-review (sem subagente; gates rodados pelo humano). Resultados: tsc web 0 erros · vitest web 38/39 → 1 falha real achada e corrigida · check-legacy-tokens OK · pnpm -w build verde (api+web+shared) · jest api 272/272.
Final: fixed App.test "mostra o acesso a area de login no cabecalho" — header novo usava <button> para Entrar; teste pinma role=link (comportamento legado preservado do Pill href="/entrar"). Correção no componente (âncora /entrar com classe ghost), não no teste. Rerun esperado: 39/39.

---

## Performance pacote Opção 1 (2026-12-10, sem commit)
A1: .env raiz — DATABASE_URL já estava em 6543 (ok); DIRECT_URL apontando pooler:5432 comentado/desativado com nota do host direto real (db.<ref>.supabase.co:5432).
B1+B2: App.tsx Shell — revalidação com TTL 60s (focus/visibility respeitam; evento content-changed força imediata); revision só bumpa quando JSON.stringify(payload) muda (sem re-render global em resposta idêntica).
A2: apps/api package.json — dev continua nest start --watch (SWC não instalado; ruling: manter default p/ não quebrar boot) + script novo "dev:fast": nest build && node dist/main.js (runtime prod-like p/ medir sem overhead ts-node). Para SWC depois: pnpm add -D @nestjs/swc... (não feito).
A3: public.controller.ts — 4 endpoints (/public/content|plans|settings|carousels) agora via sendWithEtag: Cache-Control public max-age=30 stale-while-revalidate=300 + ETag fraca sha1 + 304 em if-none-match. Passthrough res; retorno void.
Ruling A3: ETag compara string exata do If-None-Match (fraca W/"..") — clientes que enviam lista de etags podem perder o 304 (custo: reenvio do body, nunca resultado errado).
Espera na validação: jest api ainda 272/272 (controller não tem spec própria; public.service.spec intacto), vitest web 39/39, tsc ambos 0 erros.



Task 7: complete (sem commit). Pill removido de ui.tsx (único uso StaticPage convertido p/ Button); aliases legados (--color-gold/rust/spice/clove/cardamom/saffron/chili) deletados do @theme light e dark; 2 resíduos finais limpos (accent gold→ink InstructorArea L395, bg-chili→bg-crimson AdminArea L152); scripts/check-legacy-tokens.mjs criado + script npm "check:design"; grep global das classes/vars/hex antigas = ZERO matches em src/.

Pendências para o usuário (shell indisponível):
1. Apagar fisicamente os 5 arquivos órfãos (marcados delete-me-please): apps/web/src/routes/Mockup.tsx, routes/MockupCursor.tsx, components/ui-cursor.tsx, components/layout-cursor.tsx, styles/theme-cursor.css.
2. (Opcional) pnpm add -D @fontsource/jetbrainsmono e importar 400/500 em main.tsx p/ mono exato; sem isso fallback ui-monospace/Menlo.
3. Rodar validação: pnpm --filter @destak/web exec tsc --noEmit -p tsconfig.json; pnpm --filter @destak/web test; node apps/web/scripts/check-legacy-tokens.mjs; pnpm -w build; pnpm --filter @destak/api test.
4. Smoke visual dev server: /, /entrar, /comprar/:planId, /pagamento/:token, /aluno, /instrutor, /admin* — light+dark via toggle.






