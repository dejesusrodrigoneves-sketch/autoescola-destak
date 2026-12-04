# Destak — Production Readiness Design

- **Status:** proposta para revisão; não autoriza alteração de código por si só.
- **Data:** 2026-11-24.
- **Origem:** revisão estática de segurança e UI/UX realizada nesta sessão.
- **Documento pai:** `docs/spec.md`.

## Objetivo

Eliminar perdas e regressões financeiras, aplicar autorização também no servidor, tornar a administração compreensível e acessível e estabelecer critérios verificáveis de produção, sem reescrever a arquitetura nem trocar a identidade visual neste pacote.

## Não objetivos

- Migrar o tema para `DESIGN2.md`.
- Introduzir microserviços, Kubernetes ou uma nova SPA administrativa.
- Substituir Asaas, Evolution, Prisma, Railway ou Cloudflare.
- Enviar senhas por WhatsApp/e-mail ou pedir a senha antiga na troca voluntária (decisão anterior preservada).
- Cobrar dados de cartão no site; a fatura hospedada continua obrigatória.

## Restrições globais

- Monorepo pnpm; Node `>=22`; TypeScript com `exactOptionalPropertyTypes`.
- API NestJS 11 + Prisma/PostgreSQL; web React 19 + Tailwind 4 + Vitest/Playwright.
- Toda mudança de schema usa migration SQL aditiva e `prisma generate`.
- Nenhum segredo real entra em teste, documentação ou repositório.
- O responsável executa comandos e commits; nesta sessão o agente escreve código/documentos, mas não promete execução local.
- UI nova ou redesenhada exige mockup e aprovação antes do código; correções de comportamento seguem os testes deste plano.
- Respostas de erro continuam em português, sem stack ou segredo.

## Pacote A — Integridade financeira e notificações

### Webhook

`WebhookEvent` ganha `attempts`, `lastError` e `nextRetryAt`. Banco indisponível produz `503`, nunca `200`. Duplicata só é ignorada quando o evento está em estado final (`PROCESSED`, `IGNORED`, `UNMATCHED`); `RECEIVED`/`FAILED` pode ser reprocessado.

Transições financeiras aceitas:

- `PAID`: de `PENDING`/`OVERDUE`; repetir em `PAID` não altera `paidAt` nem gera novo aviso.
- `OVERDUE`: somente de `PENDING`/`OVERDUE`.
- `CANCELED`: somente de `PENDING`/`OVERDUE`/`CANCELED`.
- `REFUNDED`: de `PAID`/`REFUNDED`; qualquer outra origem exige conciliação manual.
- `REFUNDED` é terminal para eventos automáticos posteriores.

A cobrança, o evento e o item deduplicado da outbox são gravados na mesma transação. O webhook nunca chama `processPending()`.

### Fila WhatsApp

`NotificationLog` ganha `dedupeKey` único opcional e `sendingAt`. Pagamento usa `payment-confirmed:<chargeId>`. Workers adquirem itens com `updateMany` condicional; somente quem altera para `SENDING` envia. `SENDING` expira após 2 minutos e volta à fila. Simulação só existe fora de produção e nunca é apresentada como envio real.

### Checkout e estorno

`Charge` ganha `idempotencyKey` único opcional, `gatewayState` e `gatewayError`. O cliente reutiliza a mesma chave apenas ao repetir exatamente o mesmo payload; alterar qualquer campo gera outra chave. O registro local é criado antes das chamadas externas e cada etapa persistida permite retomada sem duplicar cliente/pagamento. Se a resposta do gateway se perder, a reconciliação consulta `externalReference` antes de criar outro pagamento.

Estorno `FAILED` pode ser retomado no mesmo registro. `DONE`/`PROCESSING` bloqueia duplicidade. Antes de repetir uma chamada cujo resultado é incerto, o backend consulta o pagamento no Asaas.

## Pacote B — Autenticação e configuração

### Boot e cookies

Em produção, boot falha sem `JWT_SECRET` forte (mínimo 32 caracteres e diferente do fallback), banco, URLs públicas HTTPS, CORS explícito e segredos dos serviços habilitados. O fallback de JWT só existe em desenvolvimento/teste. Healthcheck falha sem banco em produção.

O cookie continua `httpOnly`, `Secure`, `SameSite=Strict`, com `Domain` derivado de `COOKIE_DOMAIN` somente quando configurado. Produção exige site e API sob o mesmo domínio registrável configurado; não se usa `SameSite=None` para contornar hospedagem em domínios diferentes.

### Autorização e sessões

`JwtAuthGuard` consulta o usuário atual por ID e rejeita conta ausente/inativa, papel divergente e `authVersion` divergente. O JWT ganha `ver`. Apenas `GET /auth/me`, login/refresh/logout/first-access e `POST /auth/change-password` são permitidos enquanto `mustChangePassword=true`.

Troca da própria senha incrementa `authVersion`, revoga todas as sessões e exige novo login. Reset administrativo e first-access fazem o mesmo. Rotação de refresh usa atualização condicional atômica; somente uma chamada paralela vence.

Gerar link de redefinição exige a senha atual do administrador, assim como reset manual, e grava auditoria com autor, alvo e IP. Login com e-mail inexistente executa `verify()` contra hash Argon2 fictício. Webhook token usa comparação de tempo constante.

### Configurações

Toda chave administrável tem validador específico no backend: telefones, e-mail, CNPJ, URLs, tamanhos de SEO e templates. Chaves desconhecidas geram erro explícito. Ações de WhatsApp registram o administrador autenticado e atualizam `updatedByUserId`.

## Pacote C — UI/UX

### Regressões corrigidas

- Exclusão usa `GET /admin/students/:id/removal-preview`; nunca `/me/charges`.
- Lista devolve `deletedAt` e distingue removidos.
- Faltas exibem o número real; cartão nunca aparece como boleto.
- `Plan.highlight` existe no schema e na API; no máximo um plano destacado, com seleção transacional.

### Conteúdo público

Prerender continua para SEO. Após hidratar, o web revalida conteúdo/planos/carrosseis/settings via API (stale-while-revalidate), aplica o payload e atualiza a árvore sem reiniciar `AuthProvider`. Revalida ao focar a janela e ao receber `destak:content-changed`. Publicações administradas disparam esse evento. SEO pode continuar dependendo de build programado, mas a tela não depende de rebuild manual.

### Formulários e carregamento

Dados só são limpos após sucesso. Erros ficam junto ao campo e há erro geral acessível. Resumo, aulas e pagamentos têm estados independentes, retry e preservação do último dado válido.

### Acessibilidade e consistência

Um `Dialog` compartilhado cuida de foco inicial, focus trap, Escape, retorno de foco e scroll lock. A gaveta usa `inert` quando fechada e as mesmas regras. Ações destrutivas usam esse diálogo, não `prompt`/`confirm`. Toasts são `role=status`; erros persistentes são `role=alert`. Alvos móveis têm pelo menos 44×44 px; contraste é verificado com axe.

### Listas

Alunos e cobranças usam `{ items, total, page, pageSize }` com filtros no servidor. Selects usam `/admin/students/options`. Busca tem debounce e cancelamento; filtros ficam na URL. Mobile usa cartões equivalentes, não apenas tabela rolável.

## Pacote D — Privacidade, validação e go-live

### Mídia

Upload novo vai para bucket privado de rascunhos e gera URL assinada curta para o admin. Publicar copia para o bucket público somente após consentimento; despublicar/excluir remove a cópia pública. Registros guardam `mediaPath`, não apenas URL.

### Retenção e observabilidade

Job diário expira sessões/tokens, aplica seis meses aos logs operacionais e cinco anos aos registros fiscais, com testes de fronteira. Não apaga documento fiscal dentro do prazo. Request ID aparece na resposta e nos logs; logs não contêm senha, cookie, token ou corpo de WhatsApp. Overview mostra webhook parado, fila envelhecida e indisponibilidade de banco/gateway.

### Aceite

E2E cobre compra Pix + webhook idempotente, eventos fora de ordem, refresh paralelo, troca obrigatória de senha, estorno com falha/retry e exclusão nos dois modos. Axe cobre landing, login, gaveta e diálogos. CI executa lint, typecheck, unitários, build e E2E; documentação cobre restore de backup, rate limit no edge, uma única réplica até rate limit distribuído, CSP restrita e rotação de segredos.

## Abordagens consideradas

1. **Quatro pacotes incrementais (escolhida):** cada um entrega software testável e reduz risco antes do próximo.
2. Um único mega-pull-request: rejeitado pelo risco de revisão e rollback.
3. Reescrita visual/arquitetural antes da segurança: rejeitada; aumentaria superfície sem corrigir perdas financeiras e de sessão.
