# Plano de Implementação — Checkout 500 (erros do Asaas), callback governado, dupla resposta nas rotas públicas e operação de produção

> **For agentic workers:** a execução desta entrega é SEQUENCIAL, no workspace/branch atual, tarefa a tarefa, revisão de `git diff` ao fim de cada task. NÃO criar commits nem branches até autorização humana expressa. O modo subagent-driven (subagentes por task) SÓ é permitido se o humano autorizar explicitamente outro modelo de execução; nesse caso usar worktree dedicado. Passos usam checkbox (`- [ ]`). Números de linha são referências do dia 14/12/2026 — **revalidar no início de cada task** (grep pelos identificadores citados).

**Objetivo:** (A) nenhuma falha do Asaas chega ao pagador como `500` genérico — mínimo de R$ 5,00 vira `400` acionável, demais falhas viram `503` amigável, tudo com mapeamento centralizado e observabilidade interna segura; (B) a ausência de domínio cadastrado no Asaas não impede a cobrança — callback é governado por configuração e o erro de domínio/callback tem UM único retry sem `callback`; (C) as rotas públicas deixam de responder duas vezes (`ERR_HTTP_HEADERS_SENT`) e o filtro HTTP nunca escreve em resposta já enviada; (D) Prisma Client/banco desatualizados deixam de falhar em silêncio (liveness × readiness + pipeline de deploy); (E) operação de produção documentada, pinada por teste e com triagem das `Charge`s presas em `RECONCILE`.

**Spec:** `apps/api/src/payments/checkout.gateway-500.spec.ts` (reprodução, 4/4). Evidências dos logs do backend de 14/12/2026: 13:25:11 `Asaas /v3/payments falhou: 400 O valor da cobrança (R$ 0,01)... não pode ser menor que R$ 5,00` → `AsaasError` cru → 500; 14:15:54 e 14:16:48 `400 Não há nenhum domínio configurado em sua conta. Cadastre um site em Minha Conta na aba Informações.` → mesmo 500; rajadas contínuas de `ERR_HTTP_HEADERS_SENT` em `GET /api/v1/public/{content,plans,settings,carousels}` (Nest reenvia após `sendWithEtag`, filtro reenvia de novo e escapa sem tratamento).

## Resumo executivo

Três famílias de defeito, uma entrega: **(1)** `AsaasError` (classe `Error` pura, asaas.client.ts:5-15) escapa cru dos catches do `CheckoutService` (checkout.service.ts:323-326 e :356-364) e o `HttpExceptionFilter` (main.ts:48, global) responde 500; além disso o Asaas rejeita valores < R$ 5,00 e pagamentos com `callback` para domínio não cadastrado na conta — duas validações do gateway que hoje chegam ao pagador como 500. **(2)** `PublicController` usa `@Res({ passthrough: true })` + `sendWithEtag()` (public.controller.ts:15-29): o helper envia a resposta, o handler retorna `undefined` e o Nest tenta reenviar, o filtro tenta uma terceira vez e essa exceção escapa sem tratamento. **(3)** Operação: client Prisma pode ficar desatualizado sem sinal claro; runbook precisa cobrir callback/domínio e triagem de `RECONCILE`; UX do pagador precisa categorizar erros.

## Arquitetura e decisão do retry

**Enriquecimento do erro.** `AsaasError` passa a expor `code: string | null` lido de `body.errors[0].code` (o corpo já chega em `request()`, asaas.client.ts:119-127). `message`/`description` continuam sendo a `errors[0].description`. O corpo bruto nunca é logado.

**Helpers de classificação** (novo `apps/api/src/payments/asaas-errors.ts`, funções puras e testadas):
- `isAsaasCallbackDomainError(error: unknown): boolean` — `AsaasError` + `status === 400` + (`code === <código capturado em sandbox>` OU `description` contém `"domínio configurado"`). O código estruturado é a fonte primária; a descrição em pt-BR é fallback, nunca a única fonte de verdade. **Premissa:** o valor exato de `code` só é conhecido após captura em sandbox (Task 0, passo 1) — o helper é escrito com a constante `ASAAS_DOMAIN_ERROR_CODE` preenchível.
- `isAsaasMinValueError(error: unknown): boolean` — `AsaasError` + `status === 400` + (`code === <capturado>` OU `description` contém `"não pode ser menor que R$ 5,00"`).
- `export const PAYMENT_START_UNAVAILABLE_MESSAGE = "Não foi possível iniciar o pagamento agora. Tente novamente em instantes; se persistir, fale com a autoescola.";` e `export const MIN_CHARGE_CENTS = 500;` + `export const MIN_CHARGE_MESSAGE = "Este plano está com valor abaixo do mínimo aceito pelo gateway de pagamento (R$ 5,00). Fale com a autoescola para ajustar o plano.";`

**Fluxo do createPayment (decisão por classe de erro):**

| Erro do Asaas | Ação imediata | Retry sem callback? | Resposta ao pagador | Estado local |
|---|---|---|---|---|
| `400` domínio/callback não configurado | reconciliar por `externalReference` | **Sim, 1 única vez**, só se o 1º POST realmente enviou `callback`; payload idêntico exceto a remoção de `callback` | sucesso → fluxo normal; retry falho → `503` amigável | sucesso → `PAYMENT_CREATED`, `gatewayError` limpo pelo update comum; falho → `RECONCILE` |
| `400` outro (validação) | reconciliar | **Não** | `503` amigável; se for erro de valor mínimo do Asaas → `400` acionável (`MIN_CHARGE_MESSAGE`) | `RECONCILE` |
| `401/403` | reconciliar | **Não** | `503` amigável | `RECONCILE` + log `OP-ALERT` (provável chave/config inválida) |
| `429` | reconciliar | **Não** (sem retry imediato) | `503` amigável | `RECONCILE` |
| `5xx`, timeout, rede | **reconciliar primeiro** | **Não** — repetir POST automaticamente pode criar cobrança DUPLICADA no gateway | se reconciliação encontrar o pagamento → sucesso normal (update de estado + PIX/boleto como no fluxo comum); se não encontrar → `503` amigável | encontrado → segue fluxo; não encontrado → `RECONCILE` |

O **pós-processamento é idêntico** nos caminhos de sucesso (com ou sem erro prévio): o `charge.update` existente grava `asaasPaymentId`/`invoiceUrl`/`gatewayState: "PAYMENT_CREATED"` e `gatewayError: null` (limpa a falha inicial), e o `result()` devolve `publicToken` normalmente. Se o retry também falhar: reconciliar de novo; pagamento encontrado → sucesso; não encontrado → `RECONCILE` + cadeia de erros logada internamente + `503`.

**Governança do callback.** Decisão move-se para o `CheckoutService` via helper puro `resolveAsaasCallbackUrl(env, publicToken, method)` (novo `apps/api/src/payments/asaas-callback.ts`), que devolve `{ url: string | null; reason: string | null }`:
- env `ASAAS_CALLBACK_DOMAIN` ausente → callback desligado;
- comparar **hostname normalizado** (`new URL(...).hostname`: sem protocolo, sem porta), lowercase, sem barra final e sem ponto final;
- env divergente do hostname de `APP_PUBLIC_URL` → desligado em runtime + `reason` (o serviço loga warning);
- `APP_PUBLIC_URL` inválida (URL malformada) → desligado + `reason` (warning); o pagamento NUNCA falha só por causa do callback;
- **por método** (decisão da Task 0, passo 2): recomendação registrada — `CREDIT_CARD` envia (pagador está dentro da fatura hospedada e precisa voltar); `PIX` e `BOLETO` não enviam (PIX é pago no app do banco com o payload exibido na nossa página; confirmação é por webhook + polling). `AsaasClient.createPayment` apenas monta `callback: { successUrl, autoRedirect: true }` quando recebe `callbackSuccessUrl` — sem ler `process.env`.
- produção: `validateProductionEnv` (production-env.ts) passa a **rejeitar** env divergente do hostname de `APP_PUBLIC_URL`; desenvolvimento apenas avisa. `.env.example` ganha a variável comentada. Boot loga UMA linha: callback habilitado ou não e para qual hostname (sem segredos).

**Mapeamento centralizado.** `CheckoutService` ganha `private async failPayment(db, chargeId, cause, context): Promise<never>`: loga estruturado (`chargeId`, `context`, `error.name`, `status`, `code`; `OP-ALERT` para 401/403), chama `safeRecordGatewayError` e lança `BadRequestException(MIN_CHARGE_MESSAGE)` quando `isAsaasMinValueError(cause)`, senão `ServiceUnavailableException(PAYMENT_START_UNAVAILABLE_MESSAGE)`. `recordGatewayError` (checkout.service.ts:148-157) vira `safeRecordGatewayError`: `db.charge.update` em try/catch — falha secundária é logada (warn, com `chargeId`) e **nunca** substitui o erro principal. Rede de segurança no filtro: `HttpExceptionFilter` converte qualquer `AsaasError` que escape de qualquer rota em `503` com a mensagem amigável (log interno), sem prejudicar os catches específicos do checkout (que têm precedência por rodar antes).

**Log interno permitido:** `chargeId`, nome do erro, status e code do Asaas, contexto (`createCustomer`/`createPayment`/`createPayment-retry`). **Proibido:** corpo bruto, dados pessoais além do necessário, chave de API, payload do cliente. Banco continua gravando só `error.name`.

## Diagnóstico consolidado (evidências de 14/12/2026)

1. **13:25:11** — plano de teste a R$ 0,01 → Asaas `400` (mínimo) → `AsaasError` cru → 500. **Resolvido por dados** (preço → R$ 5,00); a defesa em código permanece necessária.
2. **14:15:54 / 14:16:48** — `400 Não há nenhum domínio configurado...` — validação do Asaus para `callback.successUrl` (checkout.service.ts:354 monta `http://localhost:5173/...` em dev; asaas.client.ts:159-161 envia `callback`). Sempre existiu atrás do erro 1.
3. **Sempre** — qualquer erro acima vira 500: re-lançamento cru + filtro sem tratamento específico.
4. **Contínuo** — `ERR_HTTP_HEADERS_SENT` em todo GET público: dupla resposta (controller passthrough + Nest + filtro).
5. **401 `/auth/refresh`** — benigno (probe de sessão do AuthProvider, auth.tsx:58). Fora de escopo.

## Cobertura de produção e observabilidade

| Camada | Mecanismo | Origem |
|---|---|---|
| Prevenção | `validateProductionEnv` rejeita APP_PUBLIC_URL http/localhost (existente) + divergência de `ASAAS_CALLBACK_DOMAIN` (novo) | production-env.ts |
| Prevenção | Mínimo R$ 5,00 na origem (DTO do plano) + runtime no checkout | Tasks 1 e 2 |
| Resiliência | Retry restrito ao erro de domínio/callback; reconciliação antes de qualquer decisão | Task 2 |
| Resiliência | Callback desligado = primeira tentativa já vai sem `callback` | Task 2 |
| Observabilidade | `503` semântico, `safeRecordGatewayError`, `gatewayState="RECONCILE"` + `gatewayError` (só `error.name`), `OP-ALERT` para 401/403 | Task 2 |
| Observabilidade | Guarda `headersSent` no filtro (log + encerramento seguro) | Task 3 |
| Observabilidade | `schemaReady()` tipada com cache + boot log + health `schema-outdated` | Task 4 |
| Operação | Runbook pinado por teste (callback/domínio + triagem RECONCILE) | Task 5 |

## Constraints globais

- **Sem commits e sem branches** até autorização humana; execução sequencial no workspace atual.
- Mensagens ao pagador em pt-BR, sem vazar `unauthorized`, `Asaas`, status HTTP do gateway ou corpo de erro.
- `gatewayError` no banco grava apenas `error.name` (nunca corpo bruto).
- Specs da API em Jest (`new X({ db } as unknown as PrismaService)`); web em Vitest + Testing Library.
- **Nenhuma migration nova** nesta entrega (follow-up: `CHECK priceCents >= 500`); **nenhuma env obrigatória nova** (`ASAAS_CALLBACK_DOMAIN` é opcional; ausente = callback desligado).
- Comportamento do QR Code PIX preservado: falha degrada para `pixPayload = null` (checkout.service.ts:386-393) — Task 2 não altera esse bloco.
- Comandos relativos à raiz do repositório (sem caminhos absolutos de máquina).
- Toda manipulação de `process.env` em testes é restaurada em `afterEach`.
- **Contagem de testes por fórmula, não por total absoluto:** baseline medido na Task 0; total final = baseline − 4 (testes do arquivo de reprodução apagado) + Σ testes adicionados por task (listados em cada task). O critério de aceite é "tudo verde com os deltas contabilizados", não um número fixo.
- Interpretação dos mocks: provam **apenas o contrato interno esperado**. A prova do comportamento real do Asaas vem da verificação em sandbox (Task 0/Task 6).

## Review Focus

1. Plano com `priceCents = 499` → `400` com "R$ 5,00" e **zero** chamadas ao gateway; `priceCents = 500` → fluxo segue (Task 1, casos 8-9).
2. `400` de domínio com callback enviado → cobrança criada no retry (payload idêntico sem `callback`), `gatewayError` limpo; nos dois POSTs falhando → exatamente 2 POSTs + `503` (Task 1, casos 5-6).
3. `5xx`/rede → reconciliação primeiro; encontrado → sucesso sem segundo POST (sem cobrança duplicada); não encontrado → `503` + `RECONCILE` (Task 1, casos 3-4).
4. `401/403`/`429` → nenhum retry; `503`; `RECONCILE`; `OP-ALERT` interno para 401/403 (Task 1, casos 1-2).
5. `304` das rotas públicas: uma única escrita, `Cache-Control`/`ETag` preservados, `If-None-Match` em formato fraco/lista/`*` tratado (Task 3).
6. Filtro: resposta já enviada → log interno + encerramento seguro, sem lançar; caminho normal intocado (Task 3).
7. QR Code PIX: bloco :386-393 intocado (verificação explícita no fim das Tasks 1-2 e 6).

---

## Task 0 — Verificações, premissas e baseline (sem mudar código)

**Objetivo:** eliminar premissas antes de implementar; registrar baseline de testes.
**Files:** nenhum (apenas leitura/registro em `.superpowers/sdd/2026-12-14-checkout-gateway-500/verificacoes.md` — criar).

**Interfaces:** produz as premissas consumidas pelas Tasks 1-2 (código real do erro de domínio; decisão de callback por método; estado do pipeline de deploy).

- [ ] **Passo 1: Capturar o erro de domínio real em sandbox (usuário executa; agente registra).** Com o painel Asaas sandbox SEM domínio cadastrado, criar um pagamento com callback:
  ```bash
  curl -sS -X POST "$ASAAS_BASE_URL/v3/payments" -H "access_token: $ASAAS_API_KEY" \
    -H "Content-Type: application/json" \
    -d '{"customer":"cus_teste","billingType":"CREDIT_CARD","value":10,"dueDate":"2026-12-20","callback":{"successUrl":"https://exemplo-invalido.test/pagamento/x","autoRedirect":true}}'
  ```
  Registrar o JSON completo do erro (campo `errors[0].code` e `description`) em `verificacoes.md` — alimenta `ASAAS_DOMAIN_ERROR_CODE` do helper. Repetir SEM o campo `callback` e confirmar que a cobrança é aceita (prova real, além dos mocks). **Não tratar o mock como prova do comportamento real.**
- [ ] **Passo 2: Decisão de callback por método.** Verificar no código (checkout.service.ts fluxo PIX/BOLETO/CREDIT_CARD; PaymentStatus.tsx:59-65 polling de 5s; PIX exibido na própria página via `pixPayload`) e na doc Asaas (callback da fatura hospedada) se PIX/BOLETO se beneficiam de redirect. Registrar a decisão (recomendação: callback só para `CREDIT_CARD`). Se a verificação contradisser, ajustar `resolveAsaasCallbackUrl` antes da Task 1 escrever os casos 5-7.
- [ ] **Passo 3: Pipeline de deploy.** Ler `railway.json` (builder `apps/api/Dockerfile`, `preDeployCommand: pnpm --filter @destak/api exec prisma migrate deploy`, healthcheck `/health`), `apps/api/Dockerfile` e `docker-compose.yml`: confirmar se `pnpm install` (e o `postinstall: prisma generate`, apps/api/package.json:7) roda no build da imagem e se a imagem pode ficar com client velho enquanto o `preDeploy` migra o banco. Registrar em `verificacoes.md` (alimenta a Task 4).
- [ ] **Passo 4: `.env.example` existe (confirmado).** Registrar o bloco Asaas (linhas 29-39) como ponto de inserção de `ASAAS_CALLBACK_DOMAIN`.
- [ ] **Passo 5: Baseline de testes.** Rodar as suítes completas e registrar os números reais em `verificacoes.md` (comando igual ao Task 6, passo 1). Todos os gates deste plano usam essa fórmula.
- [ ] **Passo 6: Revalidar as referências de linha** citadas neste plano (grep por identificadores) e corrigir o documento se necessário.

**Comandos:** os das Passo 5 (mesmos do Task 6). **Esperado:** `verificacoes.md` completo. **Aceite:** nenhuma premissa pendente marcada como "assumida sem verificação".

---

## Task 1 — Contratos: spec do gateway, mínimo, mapeamento e observabilidade (Checkpoint 1, parte A)

**Objetivo:** travar por teste TODOS os 14 casos do contrato corrigido e os helpers de classificação/callback, ANTES de implementar. Os casos de callback (5-7, 10-13) usam a decisão de método da Task 0 (passo 2) — revalidá-la antes de escrevê-los.
**Files:**
- Create: `apps/api/src/payments/checkout.gateway-failure.spec.ts`
- Delete: `apps/api/src/payments/checkout.gateway-500.spec.ts`
- Create: `apps/api/src/payments/asaas-errors.spec.ts`
- Create: `apps/api/src/payments/asaas-callback.spec.ts`

**Interfaces:**
- Consumes: `CheckoutService` (checkout.service.ts), `AsaasError` (asaas.client.ts), stub de `global.fetch` com **fila de respostas** (helper abaixo), fixtures `input()`/`makeDb()`/`makeCharge()` do arquivo de reprodução (copiar, incluindo os campos de `sameCheckout`).
- Produces: contrato completo do Task 2; helpers `isAsaasCallbackDomainError`/`isAsaasMinValueError`/`PAYMENT_START_UNAVAILABLE_MESSAGE`/`MIN_CHARGE_CENTS`/`MIN_CHARGE_MESSAGE` (asaas-errors.ts); contrato de `resolveAsaasCallbackUrl(env, publicToken, method) → { url: string | null; reason: string | null }` (asaas-callback.ts); `AsaasError.code`.

- [ ] **Passo 1: Helper de sequência de fetch na spec.** Fila de respostas/erros que captura `{ method, url, bodyJson }` de cada chamada:
  ```ts
  type FetchStep = { status: number; body?: unknown } | { networkError: true };
  function useFetchQueue(steps: FetchStep[]) {
    const calls: { method: string; url: string; bodyJson?: unknown }[] = [];
    global.fetch = jest.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: init?.method ?? "GET", url, bodyJson: init?.body ? JSON.parse(String(init.body)) : undefined });
      const step = steps.shift();
      if (!step) throw new TypeError("fetch queue vazia");
      if ("networkError" in step) throw new TypeError("fetch failed");
      return { ok: step.status >= 200 && step.status < 300, status: step.status, json: async () => step.body ?? {} };
    }) as unknown as typeof fetch;
    return calls;
  }
  ```
- [ ] **Passo 2: Escrever os casos 1, 2, 4, 7, 14** (usar `method: "BOLETO"` e sem `ASAAS_CALLBACK_DOMAIN`, assim nenhum POST leva `callback`): 1) createCustomer 401 → `HttpException` 503, mensagem com "fale com a autoescola", sem "unauthorized"/"Asaas"/status bruto, `charge.gatewayState === "RECONCILE"`, **nenhum** POST de pagamento; 2) createPayment 401 → exatamente **um** POST de pagamento, sem retry, 503 + `RECONCILE`; 4) rede/timeout no createPayment + reconciliação vazia → **nenhum** retry, 503 + `RECONCILE`; 7) outro 400 de validação → exatamente um POST de pagamento, sem repetição, 503; 14) `db.charge.update` rejeita ao gravar `gatewayError` → mesmo 503 amigável, sem 500 secundário.
- [ ] **Passo 3: Escrever os casos 3, 8, 9.** 3) rede/timeout no createPayment + reconciliação **encontra** o pagamento → sucesso, exatamente um POST de pagamento, `db.charge.create` chamado **uma vez** (nenhuma cobrança duplicada), resultado com `publicToken`; 8) `db.plan.findUnique` → `{ ...PLAN, priceCents: 499 }` → `BadRequestException` com "R$ 5,00" e **zero** chamadas a `fetch`; 9) `priceCents: 500` → fluxo segue até o gateway (POST de customer acontece).
- [ ] **Passo 4: Specs dos helpers** (`asaas-errors.spec.ts`): `isAsaasCallbackDomainError` — verdadeiro por `code` capturado, verdadeiro por descrição (fallback), falso para erro não-Asaas/falso para 500; `isAsaasMinValueError` — verdadeiro por descrição/code, falso caso contrário. `AsaasError` — `code` extraído de `body.errors[0].code` (fixture de corpo com e sem `code`).
- [ ] **Passo 5: Escrever os casos de callback e retry (5, 6, 7, 10, 11, 12, 13)** na mesma spec (usar `method: "CREDIT_CARD"` conforme a decisão da Task 0 — recomendação: callback só no cartão): 5) `400` de domínio/callback no 1º POST (com `callback` no body) + reconciliação vazia → 2º POST com payload **idêntico exceto a ausência de `callback`** → sucesso, `gatewayState: "PAYMENT_CREATED"`, `gatewayError: null` (limpo), `publicToken` no resultado, exatamente 2 POSTs de pagamento; 6) `400` de domínio nos DOIS POSTs → exatamente 2 tentativas, `503`, `RECONCILE`; 7) outro `400` → exatamente 1 tentativa, sem repetição (já coberto no Passo 2 — reforçar aqui com callback no 1º POST para provar que o retry NÃO acontece fora do erro de domínio); 10) sem `ASAAS_CALLBACK_DOMAIN` → 1º POST sem a chave `callback`; 11) `ASAAS_CALLBACK_DOMAIN` igual ao hostname de `APP_PUBLIC_URL` → `callback.successUrl === "https://app.destak.com.br/pagamento/public-token-1"`; 12) env definida, divergente do hostname → sem `callback`; 13) `APP_PUBLIC_URL` inválida (`"não-é-url"`) → sem `callback`, warning interno (`reason` registrada), pagamento segue até o fim. Criar também `asaas-callback.spec.ts` com os casos de `resolveAsaasCallbackUrl`: env ausente → `{url:null}`; env igual (case-insensitive, com porta diferente, com barra/ponto final) → url do `/pagamento/:token`; env divergente → `{url:null, reason}`; `APP_PUBLIC_URL` malformada → `{url:null, reason}`; `method: "PIX"`/`"BOLETO"` → `{url:null}` (decisão da Task 0).
- [ ] **Passo 6: Rodar para ver falhar.**
  ```bash
  pnpm --filter @destak/api exec jest src/payments/checkout.gateway-failure src/payments/asaas-errors src/payments/asaas-callback
  ```
  **Esperado ANTES:** FAIL — código atual escapa `AsaasError` cru, não valida mínimo, envia `callback` incondicionalmente, não há helpers nem `resolveAsaasCallbackUrl`.

**Comandos:** os do Passo 6. **Aceite:** 14 casos + 2 specs de helpers escritos e falhando pelos motivos certos; diff revisado (`git diff --stat` + leitura dos arquivos).

---

## Task 2 — Implementar mínimo, mapeamento seguro, callback governado e retry restrito (Checkpoints 1B e 2)

**Objetivo:** implementar em duas metades revisáveis, cada uma deixando os specs do grupo verde.
**Files:**
- Modify: `apps/api/src/payments/asaas.client.ts` (enriquecer `AsaasError` com `code`; `createPayment` continua só montando `callback` quando recebe `callbackSuccessUrl`)
- Create: `apps/api/src/payments/asaas-errors.ts`, `apps/api/src/payments/asaas-callback.ts`
- Modify: `apps/api/src/payments/checkout.service.ts`
- Modify: `apps/api/src/common/http-exception.filter.ts` (rede de segurança para `AsaasError` escapado → 503)
- Modify: `apps/api/src/admin/plans/plans.dto.ts` (prevenção na origem: `@Min(500)` em ambos os `priceCents`) e `apps/api/src/admin/plans/plans.dto.spec.ts` (fronteira 499/500)

**Interfaces:**
- Consumes: specs da Task 1 (14 casos + 2 specs de helpers); `PrismaClientKnownRequestError` (P2002, checkout.service.ts:277-291).
- Produces: `MIN_CHARGE_CENTS`, `MIN_CHARGE_MESSAGE`, `PAYMENT_START_UNAVAILABLE_MESSAGE`, `isAsaasCallbackDomainError`, `isAsaasMinValueError`, `AsaasError.code`, `resolveAsaasCallbackUrl` (asaas-callback.ts, assinatura fixada na Task 1); `CheckoutService.failPayment` (privado) e `safeRecordGatewayError`; comportamento do filtro para `AsaasError`.

- [ ] **Passo 1 (Checkpoint 1B — mapeamento + mínimo):** criar `asaas-errors.ts` com as constantes/helpers; enriquecer `AsaasError` com `code` (parse de `body.errors[0].code`, sem mudar a assinatura atual `(status, message, body)`); em checkout.service.ts: `safeRecordGatewayError` (try/catch em `db.charge.update`, warn com `chargeId` em falha secundária), `failPayment(db, chargeId, cause, context)` (log estruturado: chargeId/context/name/status/code; `OP-ALERT` quando status 401/403; `safeRecordGatewayError`; lança `BadRequestException(MIN_CHARGE_MESSAGE)` se `isAsaasMinValueError`, senão `ServiceUnavailableException(PAYMENT_START_UNAVAILABLE_MESSAGE)`); validar mínimo após o check de `plan.active` (`if (plan.priceCents < MIN_CHARGE_CENTS) { this.logger.warn("plano abaixo do mínimo", { planId: plan.id, priceCents: plan.priceCents }); throw new BadRequestException(MIN_CHARGE_MESSAGE); }`); trocar os re-lançamentos dos catches de `createCustomer` (:323-326) e `createPayment` (:356-364) por `failPayment`. **Rodar** `pnpm --filter @destak/api exec jest src/payments/checkout.gateway-failure src/payments/asaas-errors` → casos 1,2,3,4,7,8,9,14 verdes. **Não tocar** no catch do `charge.create` (:277-291) nem no bloco do QR (:386-393) — verificar no diff.
- [ ] **Passo 1b (prevenção na origem do mínimo):** em plans.dto.ts, substituir `@Min(1, { message: "O valor precisa ser maior que zero" })` do `CreatePlanDto.priceCents` (:27-29) por `@Min(500, { message: "O preço mínimo do plano é R$ 5,00 (limite do gateway de pagamento)." })` e aplicar o mesmo `@Min(500, ...)` ao `priceCents?` do `UpdatePlanDto` (:71 — revalidar). Em plans.dto.spec.ts, acrescentar a fronteira: `priceCents: 499` → erro contendo "R$ 5,00"; `priceCents: 500` → nenhum erro de preço (o teste existente de `priceCents: 0` continua inválido). **Decisão registrada:** planos inativos também ficam ≥ R$ 5,00 (o gateway rejeita a cobrança de qualquer forma; regra de negócio para planos gratuitos segue como follow-up). Rodar `pnpm --filter @destak/api exec jest src/admin/plans` → PASS.
- [ ] **Passo 2 (Checkpoint 2 — callback + retry):** criar `asaas-callback.ts` com `resolveAsaasCallbackUrl(env, publicToken, method)` (regras da seção Arquitetura; `method` conforme decisão da Task 0 — recomendação: só `CREDIT_CARD`); no bloco do createPayment (:334-378): calcular `callbackUrl` ANTES do 1º POST; no catch, a ordem obrigatória é: (a) reconciliar por `externalReference`; (b) se não encontrou E o 1º POST realmente enviou `callback` E `isAsaasCallbackDomainError(e1)` → UM retry com payload idêntico sem `callbackSuccessUrl`; (c) retry falho → reconciliar de novo; (d) só então `failPayment` (caso do `e2`); sucesso em qualquer ponto → segue o pós-processamento comum (update grava `gatewayError: null`, `gatewayState: "PAYMENT_CREATED"`; `result()` devolve `publicToken`). **Rodar** a suíte completa de payments → 14 casos verdes. Verificar no diff que o QR não mudou.
- [ ] **Passo 3 (rede de segurança do filtro):** em http-exception.filter.ts: (a) `if (response.headersSent)` → logar `método/rota/requestId + error.name` e `if (!response.writableEnded) response.end();` e retornar (Task 3 detalha os testes); (b) `if (exception instanceof AsaasError)` → responder 503 com `PAYMENT_START_UNAVAILABLE_MESSAGE` + log interno estruturado (sem corpo bruto).
- [ ] **Passo 4: Rodar pagamentos + common.**
  ```bash
  pnpm --filter @destak/api exec jest src/payments src/common
  ```
  **Esperado DEPOIS:** PASS (inclui checkout.idempotency e asaas.headers — o enriquecimento do `AsaasError` não quebra a asserção de não-vazamento da chave, asaas.headers.spec.ts:43-50).

**Comandos:** os dos Passos 1, 2 e 4. **Aceite:** 14 casos + helpers verdes; `git diff` revisado; QR PIX intocado; nenhum `process.env` lido dentro de `AsaasClient.createPayment`.

---

## Task 3 — Eliminar a dupla resposta nas rotas públicas e blindar o filtro (Checkpoint 3)

**Objetivo:** provar por integração que cada requisição pública gera UMA escrita na resposta.
**Files:**
- Modify: `apps/api/src/public/public.controller.ts` (4× `@Res({ passthrough: true })` → `@Res()`; `sendWithEtag` ganha `etagMatches` com tratamento de ETag fraca/lista/`*`)
- Modify: `apps/api/src/common/http-exception.filter.ts` (já iniciado na Task 2 — completar comportamento de `headersSent`)
- Create: `apps/api/test/public-headers.e2e-spec.ts` (supertest + TestingModule), `apps/api/src/public/public.controller.spec.ts` (unitário: pins + `etagMatches`), `apps/api/src/common/http-exception.filter.spec.ts`

**Interfaces:**
- Consumes: `PublicController`/`PublicService` (construtor de PublicService recebe só `PrismaService` — verificado, public.service.ts:28), config jest-e2e existente (`test/jest-e2e.json`, package.json:15).
- Produces: rotas públicas com `@Res()` (Nest não reenvia); `etagMatches(headerValue, etag): boolean`.

- [ ] **Passo 0 (verificação):** `grep -r "APP_INTERCEPTOR" apps/api/src` + revisar PublicModule — confirmar que nenhum interceptor/guard das rotas públicas depende do retorno do handler depois do envio manual. Registrar em `verificacoes.md`.
- [ ] **Passo 1: Specs unitários que falham antes da correção.** `public.controller.spec.ts` (mock de `Response` com `setHeader/send/status/end` jest.fn + `req.headers`): sem `If-None-Match` → `res.send` UMA vez, nunca `status(304)`; com ETag igual → `status(304).end()` e nunca `send`; **etiqueta fraca em variantes** — `If-None-Match` com a mesma ETag em formato forte (sem `W/`), em lista `etag, etag2` e `*` também devem dar 304 (helper `etagMatches` com comparação fraca: ignorar prefixo `W/` de ambos os lados); 304 preserva `Cache-Control`/`ETag` (setados antes). `http-exception.filter.spec.ts`: (a) caminho normal — headers não enviados, `Error` genérico → `response.status(500).json(...)` com `message: "Internal server error"`; (b) `headersSent = true` → chama log, NÃO chama `status`/`json`, e `response.end()` é chamado se `writableEnded` for falso; (c) `AsaasError` escapado → 503 com `PAYMENT_START_UNAVAILABLE_MESSAGE`.
- [ ] **Passo 2: Teste de integração (prova do defeito real).** `test/public-headers.e2e-spec.ts` com `Test.createTestingModule({ controllers: [PublicController], providers: [{ provide: PublicService, useValue: stub }, { provide: PrismaService, useValue: stub }] })` + `app.init()` + supertest sobre `app.getHttpServer()`: (1) GET sem `If-None-Match` → 200 com corpo; (2) GET com a ETag recebida → **304 sem corpo**; em ambos, capturar o log do Jest e garantir que **nenhum** `ERR_HTTP_HEADERS_SENT` ocorre (assinar `jest.spyOn(console, "error")`/logger e asserção de ausência + resposta única). Rodar via `pnpm --filter @destak/api run test:e2e`. **Justificativa de fallback:** se a integração completa for inviável por dependência transitiva do AppModule (documentar o motivo em `verificacoes.md`), o fallback é um teste que inspecione o metadata do decorator (`Reflect.getMetadata` de parâmetros do handler) provando que `passthrough` está desabilitado nos 4 handlers — menos forte, registrado como tal.
- [ ] **Passo 3: Implementar.** Trocar para `@Res()` nos 4 handlers; introduzir `etagMatches` em `sendWithEtag`; completar o filtro (`headersSent` → log + `end()` se necessário; já com rede `AsaasError` da Task 2). **Decisão registrada:** manter o tratamento condicional manual (o condicional automático do Express via ETag só existe em `sendFile`/estáticos; aqui a resposta é JSON com `Cache-Control` próprio — reuso não se aplica sem trocar a forma de resposta).
- [ ] **Passo 4: Rodar tudo da área.**
  ```bash
  pnpm --filter @destak/api exec jest src/public src/common
  pnpm --filter @destak/api run test:e2e
  ```
  **Esperado ANTES (Passos 1-2):** filtro falha no caso `headersSent`; e2e mostra a dupla escrita. **Esperado DEPOIS (Passo 3-4):** PASS.

**Comandos:** acima. **Aceite:** e2e sem nenhum `ERR_HTTP_HEADERS_SENT`; 304 com headers preservados; diff revisado.

---

## Task 4 — Schema, Prisma Client e deploy (Checkpoint 4)

**Objetivo:** resolver a causa raiz do client desatualizado e separar liveness de readiness.
**Files:**
- Modify: `apps/api/src/prisma/prisma.service.ts` (`schemaReady` tipada + cache TTL; `onModuleInit` log de schema)
- Modify: `apps/api/package.json` (script `build` ganha `prisma generate`; `dev` ganha `prisma generate` como pré-passo; `dev:fast` idem)
- Modify: `railway.json` (`preDeployCommand` ganha `prisma generate` após `migrate deploy`)
- Test: `apps/api/src/prisma/prisma.service.spec.ts` (criar)

**Interfaces:**
- Produces: `schemaReady(): Promise<boolean>` — assinatura mantida (health.controller.ts:20 e health.controller.spec.ts:39 dependem dela).

- [ ] **Passo 1: Testes que falham.** Mock do client via `(service as unknown as { client: unknown }).client = mock`: (1) `mock.charge.findFirst` rejeita com `PrismaClientValidationError` (simula client velho com banco novo) → `schemaReady()` **false**; (2) resolve → true; (3) chamadas repetidas dentro de 30s consultam o client **uma vez** (cache TTL); (4) após expirar o TTL, consulta de novo.
- [ ] **Passo 2: Rodar para ver falhar.** `pnpm --filter @destak/api exec jest src/prisma` → o `schemaReady()` atual usa `$queryRaw` (asaas não detecta client velho) → caso 1 falha.
- [ ] **Passo 3: Implementar.** `schemaReady()` usa a sondagem canária **tipada** `this.client.charge.findFirst({ select: { consentWhatsapp: true }, take: 1 })` — justificativa: chamada tipada valida as colunas da migration mais recente E os metadados do client gerado (client velho lança `PrismaClientValidationError` mesmo com o banco atualizado; `$queryRaw` não detecta isso). Cache TTL 30s em memória. `onModuleInit`: após "Banco conectado.", se `!(await this.schemaReady())` → `logger.error("Schema do banco/Prisma Client desatualizado: rode prisma migrate deploy, prisma generate e reinicie. Rotas de pagamento falham até lá.")`. **Decisão de boot (produção): subir não-pronto, sem matar o processo** — a API já é desenhada para servir conteúdo público sem banco; o health passa a sinalizar `schema-outdated` (readiness) e as rotas de pagamento respondem 503 limpas; fail-fast foi descartado para não derrubar o site inteiro por drift de schema. `package.json`: `"build": "pnpm --filter @destak/shared build && prisma generate && nest build"`, `"dev": "pnpm --filter @destak/shared build && prisma generate && nest start --watch"`, `"dev:fast": "prisma generate && nest build && node dist/main.js"`. **Justificativas:** `nest start --watch` observa `src/` — a saída do generate em `node_modules/.prisma` não reinicia o watch (sem loop); `dev:fast` é mantido por ser o fluxo do smoke manual e também recebe o generate. `railway.json`: `preDeployCommand: "pnpm --filter @destak/api exec prisma migrate deploy && pnpm --filter @destak/api exec prisma generate"` — elimina a janela "imagem com client velho + banco recém-migrado" (causa-raiz investigada na Task 0, passo 3).
- [ ] **Passo 4: Rodar prisma + health + build.**
  ```bash
  pnpm --filter @destak/api exec jest src/prisma src/health
  pnpm --filter @destak/api exec tsc -p tsconfig.build.json --noEmit
  ```
  **Esperado:** PASS / 0 erros.

**Comandos:** acima. **Aceite:** canário tipado detecta client velho; cache funciona; `git diff` revisado (inclui `railway.json`).

---

## Task 5 — Runbook pinado, UX do pagador e triagem operacional (Checkpoint 5)

**Objetivo:** operação documentada e testada; UX categorizada; plano de triagem das `RECONCILE` do incidente.
**Files:**
- Modify: `docs/ops/asaas-production.md`, `apps/api/src/config/asaas-runbook.spec.ts`
- Modify: `apps/web/src/routes/Checkout.tsx` (exportar e categorizar `errorMessage`, :35-38), `apps/web/src/routes/Checkout.test.tsx`

**Interfaces:**
- Produces: runbook com seções "Callback da fatura hospedada" e "Triagem de charges em RECONCILE"; `errorMessage(cause)` categorizado; testes web novos.

- [ ] **Passo 1: Runbook — callback.** Nova seção com, verbatim: o erro `Não há nenhum domínio configurado em sua conta. Cadastre um site em Minha Conta na aba Informações.`; o passo de cadastro em `Minha Conta → Informações` do domínio igual ao host de `APP_PUBLIC_URL`; a env opcional `ASAAS_CALLBACK_DOMAIN` (host; **ausente = callback desligado**; divergente = desligado + warning); a regra por método (só `CREDIT_CARD`, conforme decisão da Task 0); o fallback (retry sem callback preserva o pagamento; redirect volta quando domínio+env estiverem certos). **Nota honesta:** as asserções por string do runbook (`asaas-runbook.spec.ts`) são pinos de completude documental, **não** prova operacional — a prova comportamental fica na validação de ambiente (production-env.spec) e nos testes de runtime (gateway-failure).
- [ ] **Passo 2: Runbook — triagem de `RECONCILE` (inclui o incidente de 14/12).** Procedimento: consultar `SELECT id, "externalReference", "gatewayError", "updatedAt" FROM "Charge" WHERE "gatewayState" = 'RECONCILE' ORDER BY "updatedAt" DESC;`; para cada uma, localizar o pagamento no Asaas por `externalReference` (`GET /v3/payments?externalReference=...`); **somente após confirmação** atualizar o estado local (marcar pago/estornar conforme o gateway); **nunca** criar nova cobrança para "resolver" uma charge ambígua sem antes confirmar que nenhum pagamento foi criado no gateway. Atualizar `asaas-runbook.spec.ts` com pinos novos: `toContain("Não há nenhum domínio configurado")`, `toContain("ASAAS_CALLBACK_DOMAIN")`, `toContain("Minha Conta")`, `toContain("RECONCILE")`, `toContain("externalReference")`.
- [ ] **Passo 3: UX — categorização do erro (web).** `errorMessage(cause)` passa a decidir por status: `ApiError` com `status` 400/409/422 → mostra `cause.message` (mensagem segura do backend); `503` → mostra `cause.message` (nosso 503 é sempre a mensagem amigável padronizada); **qualquer outro 5xx, erro de rede e desconhecido → genérico** "Não foi possível criar a cobrança. Tente de novo." (nunca a mensagem crua de um `ApiError 5xx` desconhecido — ex.: `ApiError(500, "unauthorized — Asaas")` vira genérico). Exportar a função. Testes (Vitest): `ApiError(400, "mensagem segura")` → mensagem segura; `ApiError(503, PAYMENT_START_UNAVAILABLE_MESSAGE)` → mensagem amigável; `ApiError(500, "unauthorized — Asaas")` → genérico, sem vazamento; `new Error("falha de rede")` → genérico.
- [ ] **Passo 4: UX — duplo envio (cobertura).** O código já protege: `submitting` cancela reenvio (`if (!plan || submitting) return;`, Checkout.tsx:79) e o botão desabilita (`disabled={submitting || ...}`); idempotência estável por tentativa lógica via `checkoutRequestKey` (Checkout.tsx:45-51, já testado). **Cobrir com teste:** mock de `apiFetch` com promessa pendente, preencher o formulário (helper `fillValidForm()` na spec reutilizando os labels existentes), clicar em "Ir para o pagamento" duas vezes → `apiFetch` chamado **uma vez**. Se o fill completo for excessivamente frágil no jsdom, registrar a limitação e cobrir no mínimo a asserção de botão desabilitado durante o envio pendente.
- [ ] **Passo 5: Rodar.**
  ```bash
  pnpm --filter @destak/api exec jest src/config/asaas-runbook
  pnpm --filter @destak/web test -- src/routes/Checkout.test.tsx
  ```
  **Esperado:** PASS.

**Comandos:** acima. **Aceite:** runbook com as duas seções + pinos verdes; web com 5 testes novos; diff revisado.

---

## Task 6 — Gates finais, rollout e smoke (Checkpoint 6)

**Objetivo:** provar tudo verde e deixar a operação de produção segura ANTES do deploy.
**Files:** nenhum código (verificação e operação).

- [ ] **Passo 1: Suíte completa (usuário executa, da raiz do repositório):**
  ```bash
  pnpm --filter @destak/api exec tsc -p tsconfig.build.json --noEmit
  pnpm --filter @destak/api test
  pnpm --filter @destak/api run test:e2e
  pnpm --filter @destak/web test
  pnpm -w build
  ```
  **Esperado:** tsc 0 erros; jest verde com a fórmula do baseline (Task 0): `baseline_api − 4 + adicionados` (adicionados: 14 gateway-failure + 5 asaas-errors + 6 asaas-callback + ~6 public.controller/filtro + 2 prisma + 1 runbook ≈ 34; registrar o número real obtido); e2e verde; vitest verde com `baseline_web + 5`; build verde.
- [ ] **Passo 2: Verificação final do diff.** Revisar o diff acumulado das 5 tasks; conferir explicitamente que o bloco do QR Code PIX (checkout.service.ts:386-393) e o catch do `charge.create` (:277-291) estão intocados; conferir que nenhum arquivo contém caminho absoluto de máquina.
- [ ] **Passo 3: Config de produção (antes do deploy — ordem obrigatória):** (1) cadastrar o domínio exato do host de `APP_PUBLIC_URL` em `Minha Conta → Informações` no Asaas; (2) definir `ASAAS_CALLBACK_DOMAIN` com esse hostname; (3) confirmar que nenhum plano ativo de produção está abaixo de R$ 5,00 (`SELECT id, name, "priceCents" FROM "Plan" WHERE active = true AND "priceCents" < 500;`); (4) triar as `Charge`s em `RECONCILE` existentes conforme o Task 5, passo 2 — em especial as geradas nos incidentes de 14/12 (correlacionar `externalReference` no Asaas antes de qualquer mudança de estado).
- [ ] **Passo 4: Sandbox — forçar o cenário do incidente (usuário).** Com domínio NÃO cadastrado e `ASAAS_CALLBACK_DOMAIN`+`APP_PUBLIC_URL` apontando para o mesmo host: checkout `CREDIT_CARD` → 1º POST com callback rejeitado (400 domínio) → retry sem callback aceito → **exatamente um pagamento** no painel do Asaas → estado local correto (`PAYMENT_CREATED`, sem `RECONCILE`), `publicToken` retornado. Depois cadastrar o domínio e repetir → callback enviado e redirect funcionando.
- [ ] **Passo 5: Smoke local pós-correção (PIX).** Reiniciar a API; checkout PIX → sem `Erro inesperado`, sem `ERR_HTTP_HEADERS_SENT`, PIX criado (sem callback, por decisão de método).
- [ ] **Passo 6: Janela de observação pós-deploy (critérios objetivos, janela definida pelo humano; sugestão 48h).** Zero `ERR_HTTP_HEADERS_SENT`; zero erros de domínio/callback não tratados; taxa de 503 do checkout dentro do esperado (comparar com o volume do período); nenhuma nova `Charge` em `RECONCILE` sem triagem; logs `OP-ALERT` auditados.

**Aceite:** tudo verde; config de produção aplicada; sandbox reproduz o cenário; smoke local limpo.

---

## Checklist de rollout e rollback

**Rollout (ordem):** 1) domínio cadastrado no painel Asaas (host = host de `APP_PUBLIC_URL`); 2) `ASAAS_CALLBACK_DOMAIN` definida com esse hostname; 3) planos ativos ≥ R$ 5,00 confirmados; 4) `RECONCILE` históricos triados; 5) deploy (o `preDeployCommand` migra e regenera o client); 6) janela de observação com os critérios do Task 6.

**Rollback simples:** remover `ASAAS_CALLBACK_DOMAIN` → callback desligado já na primeira tentativa e, como o retry é restrito ao erro de domínio **com callback enviado**, o caminho de retry também fica inativo; nenhum pagamento é afetado (fatura hospedada sem redirect). Decisão de rollback baseada em: logs `OP-ALERT` (401/403), frequência de `503` no checkout, novas `RECONCILE` sem triagem e erros de domínio no log do `AsaasClient`. Rollback de código = reverter o diff das tasks (sem migration para reverter).

## Critérios finais de aceite

1. Todos os gates da Task 6 verdes com a fórmula de baseline registrada.
2. Nenhum erro do Asaas produz `500` genérico: 400 acionável para mínimo, 503 amigável para o restante, rede de segurança no filtro.
3. Callback governado por config; retry restrito ao erro de domínio com callback enviado, no máximo uma vez, com reconciliação antes e depois.
4. Rotas públicas: uma escrita por requisição, 304 com headers preservados, zero `ERR_HTTP_HEADERS_SENT` (e2e).
5. Filtro nunca escreve em resposta já enviada e nunca derruba o processo.
6. Client desatualizado é detectado (canário tipado + cache) e o deploy regenera o client.
7. Runbook cobre callback/domínio, `ASAAS_CALLBACK_DOMAIN` e triagem de `RECONCILE`, pinado por teste; UX do pagador categorizada e testada.
8. QR Code PIX e catch do `charge.create` intocados; nenhuma migration; nenhuma env obrigatória; nenhum commit/branch.

## Follow-ups explicitamente fora de escopo desta entrega

1. Migration com `CHECK ("priceCents" >= 500)` na tabela `Plan` — **após** auditar planos existentes (nenhuma migration nesta entrega, por constraint).
2. Canal formal de alerta operacional (hoje `OP-ALERT` é log estruturado, não alerta).
3. Regra de negócio para planos gratuitos/promocionais abaixo de R$ 5,00 (hoje bloqueados pelo gateway; se o negócio exigir, revisar `MIN_CHARGE_CENTS` e o fluxo).
4. Revisitar callback para `BOLETO` (hoje desligado por decisão; benefício marginal x exigência de domínio).
5. Métricas/dashboards de taxa de 503 e de `RECONCILE` (hoje: logs + consulta manual).
6. Auditoria do `Dockerfile`/CI quanto a cache de `node_modules` entre builds (Task 0 registra o estado atual; mudança de pipeline é decisão separada).
