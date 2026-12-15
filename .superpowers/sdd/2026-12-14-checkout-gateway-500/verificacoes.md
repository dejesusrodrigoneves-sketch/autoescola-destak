# Task 0 — Verificações, premissas e baseline (2026-12-14)

## Passo 1 — Captura do erro de domínio em sandbox (PENDENTE: humano)
- Comando curl definido no plano (Task 0, passo 1). Objetivos: (a) registrar `errors[0].code` real do erro "Não há nenhum domínio configurado..." para preencher `ASAAS_DOMAIN_ERROR_CODE` em `asaas-errors.ts`; (b) confirmar que cobrança SEM `callback` é aceita no sandbox.
- **Premissa ativa até lá:** o helper `isAsaasCallbackDomainError` casa por descrição (pt-BR) como fallback; `code` é fonte primária quando a constante for preenchida. Specs usam a descrição (independem da captura).

## Passo 2 — Decisão de callback por método (verificado no código)
- PIX: o checkout exibe o `pixPayload` na própria página (`PaymentStatus.tsx:138-158`) e a confirmação é por webhook + polling de 5s (`PaymentStatus.tsx:59-65`) — o pagador paga no app do banco, não na página do Asaas → callback sem benefício.
- BOLETO: página mostra "Abrir no Asaas" (link da fatura); após pagar lá, o callback traria de volta — benefício marginal e exige domínio cadastrado.
- CREDIT_CARD: o pagador é levado à fatura hospedada (`CheckoutResult.redirectUrl`, Checkout.tsx:16-20) e precisa voltar → callback com benefício real.
- **Decisão (implementada):** callback somente para `CREDIT_CARD`; `PIX`/`BOLETO` nunca enviam. Revalidar contra a doc Asaas quando conveniente; custo se errado: redirect ausente onde seria útil (baixo).

## Passo 3 — Pipeline de deploy (verificado)
- `railway.json`: builder `apps/api/Dockerfile`; `preDeployCommand: pnpm --filter @destak/api exec prisma migrate deploy`; healthcheck `/health`; start `node apps/api/dist/main.js`.
- `apps/api/Dockerfile`: L14 `pnpm install --frozen-lockfile` (dispara `postinstall: prisma generate`), L19 `prisma generate` explícito, L20 build → **a imagem sempre nasce com client coerente com o schema do momento do build**.
- **Janela de drift confirmada:** imagem construída ANTES de uma migration nova entrar no schema + `preDeploy` migrando o banco → client velho + banco novo → `PrismaClientValidationError` em runtime. Mitigação (Task 4): `prisma generate` no `preDeployCommand` após o `migrate deploy` + no script `build`.
- `docker-compose.yml`: sem serviços (dev usa Postgres nativo) — irrelevante para o client.

## Passo 4 — `.env.example` (verificado)
- Existe na raiz; bloco Asaas nas linhas 29-39 → ponto de inserção da `ASAAS_CALLBACK_DOMAIN` comentada (Task 2).

## Passo 5 — Baseline de testes (por evidência)
- API: **295** = 291 (gate 12/11, todas verdes) + 4 (checkout.gateway-500.spec.ts, rodada 14/12 13:53). Web: **40** (14/12 08:42).
- Fórmula do gate final: `API: baseline − 4 (reprodução apagada) + adicionados` · `Web: baseline + adicionados`.

## Task 3, passo 0 — Interceptors das rotas públicas (verificado 14/12)
- Nenhum `APP_INTERCEPTOR` global; único `@UseInterceptors` é o upload de mídia (media.controller.ts:32). Nenhuma rota pública depende do retorno do handler.

## Task 2/3 — Achados de runtime além do plano (verificacoes continuadas)
- P2028/25P02 nas transações interativas (e2e 14/12 17:15) → TX_OPTIONS 30s nas 4 (webhook ×3, markPaid). Ver ruling no ledger.
- E2E do webhook stale em 2 pontos corrigidos: campos obrigatórios do checkout (T6) e contagem de notificações (D1 = 2: escola + aluno).

## Passo 6 — Referências de linha revalidadas nesta sessão
- checkout.service.ts (lido integral): createCustomer catch :323-326; createPayment bloco :334-378; catch :356-364; QR PIX :386-393; catch charge.create :277-291; recordGatewayError :148-157; callback URL :354.
- asaas.client.ts (lido integral): AsaasError :5-15; request :103-137; createPayment :146-164 (callback :159-161).
- public.controller.ts (lido integral): sendWithEtag :15-29; 4 handlers `@Res({ passthrough: true })` :39/:44/:48/:55.
- http-exception.filter.ts (lido integral): 500 para não-HttpException :31-46; uso global em main.ts:48.
- prisma.service.ts (lido integral): onModuleInit :18-32; schemaReady :61-71 ($queryRaw — não detecta client velho).
- production-env.ts (lido integral): validateProductionEnv :19-74 — ponto do novo check de divergência.
- plans.dto.ts: CreatePlanDto.priceCents :27-29 (`@Min(1)`); UpdatePlanDto.priceCents :71 (revalidar decorators ao editar).
- package.json (api): postinstall :7; scripts dev/dev:fast :8-9.
- Checkout.tsx: errorMessage :35-38; guard submitting :79; checkoutRequestKey :45-51.
- PaymentStatus.tsx: polling :59-65; PIX :138-158.
- railway.json / Dockerfile / docker-compose.yml / .env.example: verificados (acima).
