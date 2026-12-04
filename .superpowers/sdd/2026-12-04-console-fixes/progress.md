# SDD ledger — plano: varredura de console 2026-12-04 (P0 login 500, refresh 204, scroll-margin, runtime content, requestId)

Setup: plano aprovado pelo responsável na mensagem anterior; execução inline, **sem commits** (decisão explícita repetida agora).
Setup: Ruling: o agente escreve código/testes, mas não consegue rodar comandos (pwsh ENOENT); o responsável roda e cola saída. Uma task só fecha com saída real de teste observada nesta sessão.
Setup: scripts task-start/task-done/sdd-workspace e skills TDD/verification não estão disponíveis nesta instalação; sigo o contrato RED→GREEN manualmente com ledger local.
Pre-flight: Task P0-1 altera auth.service/controller e api.ts (204 handling); não conflita com Tasks P1-1/P1-2 que tocam CSS e content runtime.
Task P0-1: iniciada — teste RED escrito em auth.service.spec.ts (hash/verify falhando → 401) e auth.controller.spec.ts (refresh sem cookie → 204; com cookie → rotate; cookie inválido → 401). Aguardando execução RED pelo responsável; implementação ainda não alterada.
Task P0-1: RED confirmado pelo responsável — 2 falhas/13 passes; exatamente "hash fail vira Error (não 401)" e "refresh sem cookie deu 200 (não 204)".
Task P0-1: implementação aplicada — login com hash falhando vira 401; refresh sem cookie responde 204; auth.tsx trata 204 como anônimo. Aguardando GREEN.
Task P0-1: complete (sem commit; testes 2 suites PASS 15/15; `pnpm typecheck` limpo; navegador confirmou refresh sem cookie → 204 após logout; cookie inválido continua 401 por segurança e o front agora limpa esse cookie no boot).
Task P1-1: complete (sem commit; `main [id]{scroll-margin-top:96px}` em theme.css; verificado no Chrome: #contato ficou com top 95.6px ≥ header bottom 95px, visível).
Task P1-1: Ruling: verificação de CSS feita por medição no navegador (bounding rect), não por teste unitário — custo se incorreta: regressão visual só pega no E2E/visual; mitigado pela verificação manual nesta sessão.
Task P1-2: iniciada — teste RED escrito em public-content.test.ts (loadPublicContent combina 4 endpoints, null em falha, notifyContentChanged dispara evento). Aguardando RED; implementação ainda não criada.
Task P1-2: RED confirmado — falha por módulo inexistente. Implementação aplicada: lib/public-content.ts, revalidação no Shell (mount/focus/visível/evento), notifyContentChanged após salvar em AdminContent/AdminPlans/AdminSettings/AdminProof, textos de "próximo build" atualizados. Aguardando GREEN.
Task P1-2: complete (sem commit; web 9 suites/35 testes PASS; typecheck e lint limpos).
Task P2: iniciada — teste RED escrito em common/request-id.spec.ts (middleware gera/reutiliza x-request-id; filtro inclui requestId e não vaza stack/detalhe). Implementação ainda não criada.
Task P2: RED confirmado — módulo inexistente. Implementação aplicada: request-id.middleware.ts + http-exception.filter.ts registrados no main.ts (middleware antes do helmet, filtro global). Aguardando GREEN.
Task P2: primeiro GREEN parcial — 5/5 testes PASS, mas typecheck do spec falhou por tipagem do mock; spec corrigido com getters/closures. Reaguardando typecheck.
Task P2: complete (sem commit; `@destak/api` typecheck limpo; request-id.spec 5/5 PASS; lint limpo na rodada anterior).
Task FINAL: iniciada — reexecutar varredura no Chrome após restart do backend: console sem erros, login inválido → 401, refresh sem cookie → 204, âncora visível, plano ativo aparecendo em dev.
Task FINAL: quase completo no Chrome — load sem erros de console; refresh sem cookie → 204; âncora #contato visível (top 96 ≥ header 95); landing mostrou Categoria A R$ 1.200 em runtime com chamadas /public/*; requestId presente no corpo de erro. PENDENTE: login inválido ainda retorna 500 no servidor real (teste unitário prova que hash falhando vira 401; causa real precisa do stack no log do `pnpm dev`).
Task FINAL: Ruling — causa raiz do 500 encontrada no log do responsável: `The column User.authVersion does not exist in the current database` em `db.user.findUnique` no login. Ou seja, a migration 20261124200000_user_auth_version não foi aplicada no banco dev. Correção operacional: `prisma migrate deploy` + `prisma generate`. Custo se ignorada: qualquer escrita/leitura que toque authVersion vira 500.
Task P2b: iniciada — guard no /health para detectar schema desatualizado (503 db=schema-outdated) antes de dar 500 nas rotas; teste RED em health.controller.spec.ts.
Task P2b: RED confirmado — 1 falha/2 passes (caso schema-outdated retornou 200). Implementação aplicada: PrismaService.schemaReady() (SELECT authVersion) e HealthController retorna 503 db=schema-outdated. Aguardando GREEN.
Task P2b: GREEN parcial — 3/3 testes PASS, mas typecheck do spec falhou por `as never`; spec retipado (MockRes/MockPrisma). Reaguardando typecheck.
Task P2b: complete (sem commit; `@destak/api` typecheck limpo; health.controller.spec 3/3 PASS; migration 20261124200000_user_auth_version aplicada no banco dev).
Task FINAL: re-prova no Chrome após migration: health 200 db=ok, login inválido → 401, refresh sem cookie → 204, console limpo.
