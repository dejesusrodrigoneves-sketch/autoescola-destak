# Autoescola Destak

Monorepo do site e do painel da Autoescola Destak.
A fonte da verdade é a [`spec.md`](docs/spec.md) (versão 0.3.4); decisões e premissas ficam em
[`decisions.md`](docs/decisions.md); o visual segue o [`DESIGN.md`](docs/DESIGN.md).

> **Estado atual:** landing, checkout Asaas, login (aluno/admin/instrutor), painel e área do
> aluno implementados. Programa de produção em andamento: integridade financeira e eventos
> Asaas (recebimento só por `PAYMENT_RECEIVED`, estornos parciais/integrais, boleto cancelado,
> chargeback e worker de retry) concluídos com testes; rollout, segurança de contas, UX de
> publicação e privacidade/go-live seguem os planos em `docs/superpowers/plans`. Conteúdo real
> (texto, preço, foto e depoimento — Q-17) ainda depende do dono. **Não há ativação de
> cobranças reais antes do runbook `docs/ops/asaas-production.md`.**

## Estrutura

```
apps/
  api/      NestJS (Node 22 + TypeScript + Prisma)
  web/      Vite + React + Tailwind 4 + shadcn/ui
packages/
  shared/   tipos e schemas Zod usados pelos dois lados
```

## Requisitos

- Node.js 22
- pnpm 9 (via `corepack enable`)
- Conta no Supabase com o projeto `destak-dev` criado

## Instalação

```bash
corepack enable
pnpm install
cp .env.example .env      # preencha com as URLs do Supabase
```

## Banco: Supabase

**Não há banco local.** Desenvolvimento e produção usam Supabase, em projetos separados:

| Ambiente | Projeto | Uso |
|---|---|---|
| desenvolvimento | `destak-dev` | máquina do dev e homologação |
| produção | `destak-prod` | site no ar |

Pegue as duas URLs em **Supabase → Project Settings → Database → Connection string**:

| Variável | Qual string copiar | Para que serve |
|---|---|---|
| `DATABASE_URL` | **Transaction pooler** (porta `6543`), com `?pgbouncer=true` | a aplicação |
| `DIRECT_URL` | **Session pooler** ou Direct (porta `5432`) | migrations |

Conferindo a conexão:

```bash
pnpm --filter @destak/api exec prisma migrate status
```

Se ele listar o banco e dizer que não há migrations aplicadas, as duas URLs estão certas.

> **Dois arquivos `.env`.** A aplicação lê o `.env` da raiz (via `ConfigModule`). O Prisma CLI lê o
> `.env` do diretório do pacote (`apps/api/.env`), porque ele não sobe a árvore de pastas. Ao trocar de
> projeto Supabase, atualize os dois. Ambos são ignorados pelo git.

### Migrations no Supabase

O Supabase não oferece banco de sombra, então `prisma migrate dev` não roda direto. O caminho que
funciona:

```bash
# rode dentro de apps/api
cd apps/api
mkdir prisma\migrations\20261112190000_fase2_modelo_base
pnpm exec prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script --output prisma/migrations/20261112190000_fase2_modelo_base/migration.sql
pnpm exec prisma migrate deploy
cd ../..
```

O arquivo gerado **precisa ser commitado**: é ele que a Railway aplica no deploy.

Se preferir o fluxo normal do Prisma (`migrate dev`), crie um segundo projeto Supabase só para
sombra e aponte `SHADOW_DATABASE_URL` para ele.

Redis fica de fora até a fase 5, quando entram as filas de notificação.

### RLS (obrigatório depois da migration)

O Supabase expõe o schema `public` pela API REST automática. Sem RLS, a `anon key` — que é pública —
lê qualquer tabela, inclusive o hash de senha. Rode uma vez por projeto o arquivo
[`docs/ops/supabase-rls.sql`](docs/ops/supabase-rls.sql) no SQL Editor. O Prisma continua
funcionando: ele conecta como dono das tabelas, e dono ignora RLS.

### Primeiro admin e conteúdo inicial

```bash
pnpm --filter @destak/api seed
```

Cria o usuário `ADMIN` (e-mail `admin@destak.local` se `SEED_ADMIN_EMAIL` não estiver definido) e os
blocos de conteúdo que ainda não existem. A senha provisória aparece **uma vez** no terminal —
anote. O seed é bloqueado em produção, a menos que `ALLOW_PROD_SEED=1`.

## Autenticação

Sessão em cookie `httpOnly` + token de acesso curto; senha com Argon2id (D-03).

| Rota | Quem | O que faz |
|---|---|---|
| `POST /api/v1/auth/login` | público | autentica, devolve `accessToken` e grava o cookie de refresh |
| `POST /api/v1/auth/refresh` | cookie | rotaciona o refresh; reuso revoga a família |
| `POST /api/v1/auth/logout` | cookie | revoga a sessão |
| `GET /api/v1/auth/me` | autenticado | devolve o usuário da sessão |
| `POST /api/v1/auth/first-access` | público | define a senha a partir do link |
| `POST /api/v1/admin/users/:id/password-link` | admin | gera o link de primeiro acesso |

Rotas com cookie exigem o cabeçalho `x-destak-csrf: 1` e `Origin` na lista de `CORS_ORIGINS`.

## Painel

| Rota | O que faz |
|---|---|
| `/admin` | visão geral com atalhos |
| `/admin/planos` | criar, editar valor, ativar/desativar e ver histórico de preço |
| `/admin/alunos` | cadastro de aluno, matrícula e link de primeiro acesso; clique no nome abre a ficha |
| `/admin/alunos/:id` | ficha do aluno: dados, matrícula, progresso e **gráfico de estudo por dia da semana**, aulas |
| `/admin/aulas` | agendar, registrar presença e cancelar (avisa o aluno no WhatsApp, se houver consentimento) |
| `/admin/instrutores` | cadastro de instrutor e link de primeiro acesso |
| `/admin/prova-social` | **upload de foto/vídeo** (Supabase Storage) e depoimentos; publicar exige autorização de imagem marcada |
| `/admin/cobrancas` | lista de cobranças, baixa manual, cancelamento e estorno com prévia |
| `/admin/notificacoes` | fila de envios de WhatsApp e status da conexão da Evolution API |
| `/admin/conteudo` | editar os blocos de texto que alimentam a landing |

## Mídia (fotos e vídeos)

`POST /api/v1/admin/media` (campo `file`, multipart) valida o tipo pelos **magic bytes**
(não pela extensão): JPEG/PNG/WebP até 5 MB, MP4 até 50 MB. O arquivo vai para o bucket
público do Supabase Storage (`SUPABASE_BUCKET`, ex.: `dados-destak`) e a API devolve a URL
pública. Crie o bucket como **público** no Supabase (Storage → New bucket → Public = ON).

**Fluxo da aula:** o admin agenda para um aluno; o instrutor inicia a aula no dia, pode incluir mais alunos, encerra (ou o sistema encerra em 4 h) e registra o relatório por aluno. O relatório é opcional e fica pendente na barra de notificações do instrutor até ser feito.

**Fluxo do pagamento:** o visitante escolhe o plano na landing, cai em `/comprar/:planId`, informa nome/CPF/WhatsApp e escolhe Pix, boleto ou cartão. Pix e boleto ficam na nossa página `/pagamento/:token` (com QR/copia-e-cola e atualização automática). **Cartão é redirecionado para a fatura hospedada do Asaas (`invoiceUrl`)**: o cliente digita o cartão na página segura do Asaas e volta automaticamente para `/pagamento/:token` após pagar — nenhum dado de cartão passa pelo nosso servidor. A API só marca a cobrança como paga quando o **webhook** do Asaas confirma.

**Regra de estorno:** até 7 dias do pagamento, devolução integral; depois, retenção de 10%. O estorno só é concluído com a confirmação do Asaas; falha no gateway mantém a cobrança como paga.

**Configuração do Asaas:** `ASAAS_BASE_URL` (sandbox oficial: `https://api-sandbox.asaas.com`), `ASAAS_API_KEY` (secreta, só no backend) e `ASAAS_WEBHOOK_TOKEN` (valida o header `asaas-access-token` do webhook). No painel do Asaas, cadastre o webhook em `https://<api>/api/v1/webhooks/asaas` com os eventos de pagamento. **Não existe chave pública no Asaas**: cartão é digitado na fatura hospedada.

**Ainda não entra em produção sem:** Q-17 (logo, fotos, textos e valores reais) e Q-25 (prazo de guarda, contato de privacidade). E, no go-live, **rotacionar todas as credenciais** que circularam em teste (senha do banco, service role, JWT secret, chaves Asaas e Evolution).

Endpoints usados por essas telas (todos exigem `ADMIN`):

```
GET    /api/v1/admin/plans
POST   /api/v1/admin/plans
PATCH  /api/v1/admin/plans/:id            → grava histórico se o valor mudar
PATCH  /api/v1/admin/plans/:id/status
GET    /api/v1/admin/plans/:id/history
GET    /api/v1/admin/content
PATCH  /api/v1/admin/content/:key         → grava revisão e auditoria
GET    /api/v1/admin/content/:key/revisions
GET    /api/v1/admin/settings
PATCH  /api/v1/admin/settings
```

Toda alteração de valor e de conteúdo fica registrada em `AuditLog` e em histórico próprio.

## Desenvolvimento

```bash
pnpm dev          # API em :3000 e web em :5173
```

Verificações:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## API

| Rota | Descrição |
|---|---|
| `GET /health` | healthcheck da hospedagem (fora do prefixo) |
| `/api/v1/*` | rotas de negócio, a partir da fase 2 |

O prefixo `api/v1` é global: `GET /api/v1/health` responde **404** de propósito, e existe um teste
e2e que garante isso.

## Rotas

| Rota | O que é |
|---|---|
| `/` | landing |
| `/comprar/:planId` | checkout (nome, CPF, WhatsApp, Pix ou boleto) |
| `/pagamento/:token` | acompanhamento do pagamento, com atualização automática |
| `/entrar` | login (aluno, instrutor e admin) |
| `/aluno` | área do aluno — exige perfil `STUDENT` |
| `/instrutor` | área do instrutor — exige perfil `INSTRUCTOR` |
| `/admin` | painel da autoescola — exige perfil `ADMIN` |
| `/privacidade` | política de privacidade (texto pendente, Q-25) |
| `/termos` | termos de uso (texto pendente) |
| `*` | página não encontrada |

Rotas privadas não são pré-renderizadas e têm `noindex`. A sessão é restaurada pelo cookie de refresh
ao abrir a página; sem sessão, a rota redireciona para `/entrar?next=<rota>` e volta depois do login.

## Build do site

```bash
pnpm --filter @destak/web build
```

O build faz três coisas: compila o cliente, compila o entry de servidor e **pré-renderiza** as rotas
públicas em HTML — gerando também `sitemap.xml` e `robots.txt`. Defina `SITE_URL` no ambiente para o
canonical sair correto; sem ela, o build usa um domínio de exemplo e avisa.

No prerender, o site busca `GET /public/content` e `GET /public/plans` em `API_URL` e embute o
resultado no HTML. **Se a API não responder em 3 segundos, o build segue com o conteúdo padrão** e
avisa no log — o deploy nunca quebra por causa da API. Depois de publicar conteúdo no painel, é
preciso **rebuildar o site** para o HTML estático refletir a mudança.

## Banco

Prisma, PostgreSQL no Supabase. Duas conexões:

- `DATABASE_URL`: pooler, usada pela aplicação;
- `DIRECT_URL`: conexão direta, usada apenas por migrations.

Migrations são aditivas e rodam no deploy, nunca à mão em banco remoto (ver `spec.md`, I-15).

Em desenvolvimento o banco é o projeto Supabase `destak-dev`. Nunca aponte o `.env` local para
`destak-prod`: a API e o Prisma não têm como distinguir os dois, e migration aplicada na base
errada não volta.

## Deploy

- **Web:** Cloudflare, como projeto Worker com static assets — `wrangler.jsonc` na raiz aponta para
  `apps/web/dist` com fallback de SPA. Se for usado Cloudflare Pages, o mesmo comportamento vem de
  `apps/web/public/_redirects`. Cabeçalhos de segurança em `apps/web/public/_headers`.
- **API:** Railway, via `apps/api/Dockerfile` e [`railway.json`](railway.json).

Comando de build do web (não use o build da raiz, que também compila a API):

```bash
pnpm --filter @destak/web build
```

O passo a passo da API está em [`docs/ops/railway-setup.md`](docs/ops/railway-setup.md).

## Documentos

| Arquivo | Conteúdo |
|---|---|
| [`docs/spec.md`](docs/spec.md) | requisitos, regras, modelo de dados, API, NFRs |
| [`docs/decisions.md`](docs/decisions.md) | respostas do dono, decisões técnicas, premissas, histórico |
| [`docs/DESIGN.md`](docs/DESIGN.md) | referência visual e tokens |
| [`docs/superpowers/plans/`](docs/superpowers/plans) | planos por fase |
| [`docs/ops/`](docs/ops) | runbooks de operação |
| [`docs/mockups/`](docs/mockups) | protótipos navegáveis da landing e do admin |
