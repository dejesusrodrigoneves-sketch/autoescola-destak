# Cursor Design System Migration — Design Doc

> Data: 2026-12-10 · Status: aguardando aprovação · Referências: `docs/DESIGN-fix.md`, `docs/mockups/cursor.html` (aprovado)

## Intent & Why

Substituir o design system "Hungry Tiger" (dourado/ferrugem, Antonio uppercase bold) pelo sistema
**Cursor — warm parchment editorial** (parchment canvas, ink text, ember/amber/forest accents,
peso 400, radius 4px, sombras warm) em **todo o `apps/web`**, com **dark mode** desde o início.
O mockup navegável `docs/mockups/cursor.html` foi aprovado como referência visual exata.

## Goals

1. Tokens CSS completos (light + dark) fiéis ao DESIGN-fix.md, aplicados em todo o site.
2. Mesmos nomes de classe Tailwind funcionando durante a transição (zero tela quebrada entre commits).
3. Dark mode com toggle sol/lua persistido em localStorage + sync com `prefers-color-scheme`.
4. Tipografia: Inter (UI/headings weight 400–500, tracking progressivo), JetBrains Mono (labels/metadata/code),
   Georgia/local serif (prosa editorial).
5. Componentes do mockup promovidos a código real: Button, Badge, Card, Input, TerminalInput,
   WindowFrame, TrustStrip, ThemeToggle, Tabs, Toast.
6. Landing, Checkout, PaymentStatus, Login, FirstAccess, ChangePassword, StudentArea, InstructorArea,
   AreaShell e todas as rotas Admin reestilizados.
7. Build TS + testes jest/vitest do web + `pnpm -w build` verdes ao final de cada fase.

## Non-Goals

- Mudanças de backend, API, schema, rotas, copy ou fluxo de negócio.
- Reestruturação de informação/layout (mesma hierarquia de conteúdo).
- Migração para outra lib de UI (headless/shadcn).
- Suporte a RTL, i18n, impressão.

## Anti-Goals (regras duras do DESIGN-fix.md)

- Headlines com weight ≥ 600 — nunca.
- Pill radius (≥ 9999px) em botões/cards — radius universal 4px (modais 8px).
- Ember (#f54e00) como fundo de botão/surface — apenas texto/link/acento.
- Pure #fff/#000 em qualquer superfície.
- Sombras frias/azuladas — apenas sombras warm sobre cream.
- Gradients/glows decorativos (exceto gradientes pontuais de imagem já existentes, que serão avaliados).

## Decisões-chave

### D1 — Migração por renomeação de tokens (bridge), não por rewrite imediato
Os 298 usos das classes antigas (`bg-rust`, `text-gold`, `bg-clove`, `bg-spice`, `border-gold`,
`border-cardamom`, `font-display`) continuam compilando: no novo `@theme`, cada nome antigo recebe
o valor Cursor equivalente. Um alias-map explícito vive no topo do `theme.css` com comentário de
deprecação. A migração para nomes semânticos novos (`bg-parchment`, `text-ink`, ...) acontece
arquivo-por-arquivo nas fases seguintes; ao final, os aliases são removidos e um teste garante
que nenhum uso restante deles existe no source.

Mapping oficial (bridge):

| Classe antiga | Valor novo (light) | Papel Cursor |
|---|---|---|
| `bg-rust` (canvas) | `#f7f7f4` Parchment | canvas |
| `text-gold` (texto principal) | `#26251e` Ink | primary text |
| `bg-clove` (superfície escura) | `#f2f1ed` Bone | card surface |
| `bg-spice` (superfície média) | `#f2f1ed` Bone | card surface |
| `border-gold` / `border-cardamom` | `#cdcdc9` Stone | hairline |
| `text-clove` (texto sobre gold) | `#f7f7f4` Parchment | on-accent text |
| `--color-saffron` | `#c08532` Amber | warm action |
| `--color-chili` | `#cf2d56` Crimson | error accent |
| `font-display` (Antonio) | Inter, weight 400 | cursorgothic |
| `font-ui` (Inter) | Inter | cursorgothic |

Novos tokens canônicos adicionados junto: `parchment, bone, linen, stone, mist, driftwood, ash,
ink, ember, amber, forest, verdant, crimson` + `--font-serif` (Georgia stack) + `--font-mono`
(JetBrains Mono).

### D2 — Camada global de desintoxicação tipográfica
Enquanto o rewrite por arquivo não chega, regras no `theme.css` convertem o espírito:
`h1..h4 { font-weight: 400; text-transform: none; letter-spacing: <negativo por tamanho>; }`
e utilitários `.uppercase` legados serão substituídos nas edições por arquivo. Radius legado
`rounded-[6px]`/`rounded-full` em botões/cards é trocado para `rounded-[4px]` nas edições.
Isso mantém o site coerente mesmo em commits intermediários.

### D3 — Dark mode desde o Task 1
`[data-theme="dark"]` sobrescreve os 13 tokens base (inversão semântica do mockup).
Toggle ☀️/🌙 no Header público e no shell Admin, `localStorage.theme`, sync cross-tab via evento
`storage`, respeito a `prefers-color-scheme` quando ausente saved. `color-scheme` CSS declarado.
Meta `theme-color` light/dark no `index.html`.

### D4 — Fontes
Remover Antonio (Google Fonts) e adicionar `JetBrains Mono` + manter `Inter` via **um único**
`<link>` do Google Fonts com `display=swap`. Georgia é fonte local (stack serif) — remover o
preload inválido de "georgia" do gstatic. Preload apenas woff2 de Inter/JetBrains.

### D5 — Limpeza da tentativa Vercel anterior
Arquivos órfãos quebram o build/testes hoje: `routes/Mockup.tsx`, `routes/MockupCursor.tsx`
(JSX truncado/inválido), imports em `App.tsx`, `ui-cursor.tsx`, `layout-cursor.tsx`,
`theme-cursor.css`. São **removidos** no Task 0 (o mockup canônico passa a ser
`docs/mockups/cursor.html`, fora do bundle).

### D6 — Testes
Testes atuais não pinam cores (verificado); só `AreaShell.test.tsx` pinama larguras de sidebar
(`w-[72px]`/`w-[248px]`) — preservadas. Adicionamos 1 spec nova por área crítica apenas quando o
componente ganha comportamento (ThemeToggle: persistência + atributo data-theme). Regressão visual
é validada manualmente pelo dev server + checklist por página.

## Fases (visão macro — detalhes no plano)

0. Cleanup dos artefatos Vercel quebrados + baseline verde (build/tests).
1. Tokens + fontes + dark mode + ThemeToggle + bridge de aliases.
2. Primitives (`ui.tsx`): Button/Pill/Badge/Card/Input family/Tabs/Toast/WindowFrame/TrustStrip.
3. Layout chrome: Header, Footer, WhatsAppFab, AreaShell (sidebar admin).
4. Landing sections (Hero, Blocks, Plans, SocialProof, Faq, Carousel).
5. Páginas públicas (Login, FirstAccess, ChangePassword, Checkout, PaymentStatus, Static/Legal, NotFound).
6. Áreas autenticadas (StudentArea, InstructorArea) + Admin (12 rotas).
7. Aliases removidos, teste anti-regressão, `pnpm -w build`, revisão final.

## Critério global de aceite

Ao final: nenhuma classe de cor antiga no source; `grep` de `rust|gold|clove|spice|cardamom|saffron`
retorna zero em `apps/web/src`; dark mode funcional em todas as telas; todos os testes verdes;
`node scripts/prova-deploy.mjs` continua 0 falhas; visual confere com `docs/mockups/cursor.html`.
