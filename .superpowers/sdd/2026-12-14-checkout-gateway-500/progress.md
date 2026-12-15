# SDD ledger — plan: docs/superpowers/plans/2026-12-14-checkout-gateway-500.md

Modo: INLINE (executing-plans), execução sequencial no workspace atual. **SEM COMMITS/BRANCHES** (ordem do humano). Shell indisponível ao agente (pwsh ENOENT persistente nesta sessão): comandos executados pelo humano, saídas coladas como evidência.

Pre-flight (interfaces compartilhadas):
- Task 1 → Task 2: 14 casos + helpers (asaas-errors) + resolveAsaasCallbackUrl (asaas-callback) → implementação. Sem conflito.
- Task 2 → Task 3: http-exception.filter.ts tocado nas duas (rede AsaasError na Task 2; guarda headersSent na Task 3) — mudanças aditivas no mesmo arquivo. Sem conflito.
- Task 2 → plans.dto: prevenção na origem do mínimo (correção obrigatória 5) — passo adicionado à Task 2 por ruling abaixo.
- Task 4 → health: assinatura `schemaReady(): Promise<boolean>` mantida. Sem conflito.
- Task 5 → Task 6: runbook + triagem RECONCILE alimentam rollout/smoke. Sem conflito.

## Progresso

- Task 0: complete (verificações em verificacoes.md; passos 1 e 5 do humano/por evidência — rulings abaixo).
- Task 1: complete (RED observado 14/14 — saída 14/12 15:54).
- Task 2: complete (GREEN 154/154 — saída 14/12 16:13; `pnpm --filter @destak/api exec jest src/payments src/admin/plans src/common`). Entregues: asaas-errors.ts, asaas-callback.ts, AsaasError.code/description, safeRecordGatewayError + failPayment com OP-ALERT, mínimo runtime + origem (@Min(500) em ambos os DTOs), callback governado + retry restrito, rede AsaasError no filtro. QR PIX e catch do charge.create intocados.
- Task 3: complete (**e2e 11/11** — saída 14/12 18:05; unitário 12/12 em 17:15). Entregues: @Res() ×4, etagMatches (fraca/lista/*), guarda headersSent no filtro (log "Resposta já enviada" + end() seguro), TX_OPTIONS nas 4 transações interativas, fixture do e2e de webhook atualizado (campos T6 + contagem D1 = 2). Zero ERR_HTTP_HEADERS_SENT provado em 200 e 304.
- Task 4: complete (prisma 4/4 + health verde + tsc 0 erros — saída 14/12 18:53; RED 2/4 observado 18:44). Entregues: schemaReady tipada (canário `charge.findFirst consentWhatsapp`) com cache 30s, log de boot schema-outdated (sobe não-pronto), `prisma generate` em build/dev/dev:fast, `railway.json` preDeployCommand migrando E regenerando o client. Watch não reinicia no generate (nest observa src/).
- Task 5: complete (runbook 25/25 + web 10/10 — saídas 14/12 21:03/21:21; RED observado 20:57). Entregues: runbook com seções "Callback da fatura hospedada" e "Triagem de charges em RECONCILE" pinadas por spec; Fase B alinhada ao D1 (duas notificações); `errorMessage` web categorizado (400/409/422/503 → mensagem segura; outros 5xx/rede → genérico) com 4 testes. Deferred minor: teste de UI de duplo clique no submit não escrito (form de ~12 campos, frágil no jsdom) — guards existentes apontados: `submitting` (Checkout.tsx:79), botão `disabled` (:110) e idempotência `checkoutRequestKey` (testada).

- Task 6: complete (parte de testes/gates — 14/12 21:29-21:50): tsc 0 · **API 333/333** (295 − 4 + 42; pino do preDeployCommand atualizado para pinar migrate→generate na ordem) · **e2e 11/11** · **Web 44/44** · **build verde** (generate rodando no build). Passos operacionais (config de produção, sandbox, smoke, janela de observação) entregues como checklist ao humano — sem evidência colada, a operação não é declarada concluída (regra do runbook).
- Final review: self-review (no subagent tool) — 14/12. Pontos re-checados: QR PIX (`pixPayload = null`, checkout.service.ts:475) e catch P2002 (:336) intocados; retry restrito a domínio+callback enviado, 1×, com reconciliação antes/depois; sem vazamento (specs `not.toContain("unauthorized"/"Asaas")` + spec de segredos do runbook verde); zero caminhos absolutos em src; guard headersSent antes de qualquer escrita. Achados: nenhum Critical/Important. Deferred minors abaixo.

## Deferred minors

- Teste de UI de duplo clique no submit não escrito (form ~12 campos, frágil no jsdom) — guards existentes: `submitting` (Checkout.tsx:79), `disabled` (:110), idempotência `checkoutRequestKey` (testada).
- `TX_OPTIONS` duplicado em webhook.service.ts e charges.service.ts (2 constantes locais idênticas em vez de módulo compartilhado) — custo de DRY baixo, evitou acoplar os módulos.
- `ASAAS_DOMAIN_ERROR_CODE` segue `null` até a captura em sandbox (Task 0, passo 1 — humano); helper funciona por descrição no intervalo.

- Ruling: sem worktree/branch — o humano executou todo o projeto neste workspace e ordenou "sem commits"; custo: sem histórico atômico por task, revisão por diff acumulado por checkpoint.
- Ruling: superpowers:test-driven-development não existe no catálogo desta sessão — a disciplina RED→GREEN vem dos passos do plano; custo: nenhum material.
- Ruling: baseline por evidência de execução — API 295 (291 do gate de 12/11 + 4 do arquivo de reprodução, rodada 14/12 13:53) e Web 40; re-run opcional no gate da Task 6; custo: se houver drift, a fórmula recalcula lá.
- Ruling: Task 0 passo 1 (captura do `code` real do erro de domínio em sandbox) é passo do humano — helper usa descrição como fallback com constante `ASAAS_DOMAIN_ERROR_CODE` preenchível; custo: se o code capturado contradisser a descrição, ajustar helper + specs (baixo).
- Ruling: Task 0 passo 5 (baseline) confirmado por evidências de execução anteriores em vez de re-run dedicado — economiza uma rodada com o humano; custo: baixo (gate final valida).
- Task 1: Ruling: fixtures de `publicToken` — o serviço gera o token real (`randomBytes`) e o mock grava o que o serviço envia; asserts passam a comparar com o token gravado (`charge()?.publicToken`) em vez de constante; custo: nenhum (mesma prova). RED 14/14 pelos motivos esperados (escapes crus de AsaasError, sem mínimo, callback incondicional, módulos helpers ausentes).
- Task 2: Ruling: guarda `headersSent` do filtro movida integralmente para a Task 3 — conflito interno do plano (o teste da Task 3 precisa falhar ANTES da correção); custo: nenhum (mesma entrega).
- Task 2: Ruling: guards do createPayment usam `throw await this.failPayment(...)` — `await` de Promise<never> não afunzila tipos no TS; o `throw` garante o narrowing de `payment`; custo: nenhum.
- Task 3: Ruling: `production-webhook-flow.e2e-spec` falhando com 400 no checkout é falha PRÉ-EXISTENTE — o fixture nunca recebeu os campos obrigatórios da T6 do plano anterior (birthDate/endereço/consentWhatsapp; grep confirmou ausência) e `test:e2e` não rodava desde então. Correção: fixture atualizado (teste, não sistema); custo: nenhum — o gate da Task 6 exige test:e2e verde.
- Task 3: Ruling (passo 0): nenhum `APP_INTERCEPTOR` global; único `@UseInterceptors` é o upload de mídia (media.controller.ts:32) — nenhuma rota pública depende do retorno do handler.
- Task 3: Ruling (**achado do e2e #1**, 14/12 17:15): `production-webhook-flow.e2e-spec` expôs **P2028** ("Transaction not found") + **25P02** (transação abortada) — as transações interativas do webhook/markPaid estouravam o timeout default de 5s do Prisma contra o pooler remoto (RTT alto), com provisioning + outbox dentro. Correção: `TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 }` nas 4 transações interativas (webhook.service × 3; charges.service markPaid). **Risco real de produção eliminado** (o mesmo sintoma aparecerá em prod com Supabase remoto). 25P02 é consequência da tx abortada e some junto. Custo: transação pode segurar conexão até 30s — aceitável para o volume da autoescola.
- Task 3: Ruling (**achado do e2e #2**, 14/12 17:40): e2e esperava **1** notificação por cobrança paga — expectativa STALE, anterior à decisão de produto **D1** (2 mensagens: escola + aluno, aprovada 10/12). Com consentWhatsapp=true no fixture, PAID enfileira exatamente 2 (`:school` + `:aluno`); dedupe correto (duplicata do webhook não somou — 2 e não 4). E2E atualizado para 2 nos 5 pontos (L202/212/279/305/322); custo: nenhum — alinha o teste ao produto aprovado.
