# Destak — Produção, Asaas e Go-live Design

- **Status:** em revisão pelo builder; ainda não aprovado para implementação.
- **Data:** 2026-11-28.
- **Decisão do dono:** opção A — somente `PAYMENT_RECEIVED` confirma `PAID` e avisa a escola.
- **Documentos relacionados:** `docs/superpowers/specs/2026-11-24-production-readiness-design.md`, `docs/spec.md`, `docs/ops/railway-setup.md`.

## 1. Intenção e por quê

Levar o sistema atual para produção sem cobranças duplicadas, confirmações financeiras incorretas ou perda silenciosa de eventos. O go-live deve ocorrer em etapas verificáveis, começando com credenciais desativadas, passando por uma operação real controlada e só então liberando Pix, boleto e cartão gradualmente.

A preocupação principal não é apenas “fazer a API responder”. É garantir que uma cobrança real possa ser rastreada do checkout à liquidação, que eventos duplicados/atrasados não repitam efeitos e que uma falha possa ser pausada e reconciliada sem improviso.

## 2. Estado atual comprovado

- A1 (máquina de estados): 26/26 testes passando e schema válido.
- A2 (webhook/outbox): migration aplicada, Prisma Client gerado e 22/22 testes na execução correspondente.
- A3 (fila WhatsApp): 13/13 testes.
- A4 (checkout idempotente): código alterado, mas **sem execução GREEN posterior**; não pode ser tratado como concluído.
- A5 (retry seguro de estorno): ainda não implementado.
- Pacotes B (autenticação/configuração), C (UI/UX) e D (privacidade/E2E/go-live): ainda não implementados.
- Não houve inspeção dos dashboards reais de Railway, Asaas, Supabase ou Evolution; a ativação deles depende de evidências do responsável.

## 3. Objetivos

1. Concluir e verificar checkout idempotente e retry de estorno.
2. Confirmar cobranças somente por `PAYMENT_RECEIVED`, mantendo `PAYMENT_CONFIRMED` como telemetria sem mudança financeira.
3. Impedir persistência de dados sensíveis e validar valor, método, status e referências antes de mudar uma cobrança.
4. Reprocessar eventos automaticamente, sem duplicar efeitos entre worker e entrega do Asaas.
5. Configurar Asaas de produção, webhook, domínio, retorno e logs de acordo com a documentação oficial.
6. Corrigir deploy, migrations, configurações e documentação antes da operação controlada.
7. Completar as pendências de autenticação, privacidade, mídia, backup, observabilidade e conteúdo necessárias ao go-live.

## 4. Não objetivos

- Criar ou liberar acesso do aluno automaticamente no webhook. O fluxo permanece: `PAID` → WhatsApp da escola → admin libera acesso manualmente.
- Trocar o gateway, o banco, a hospedagem ou a arquitetura do monorepo.
- Alterar o tema visual ou migrar para `DESIGN2.md` neste programa.
- Implementar split, assinaturas, Pix Automático ou antecipação.
- Criar fluxo completo de gestão/contestação de chargebacks; o escopo inclui apenas registrar, alertar e acompanhar seus eventos.
- Ativar cobranças reais antes de concluir as fases de segurança e homologação.

## 5. Anti-objetivos — resultados considerados falha mesmo se “funcionar”

- `/v3/v3` nas chamadas por configurar `ASAAS_BASE_URL` com sufixo duplicado.
- Chave sandbox em produção ou chave de produção em desenvolvimento.
- `PAYMENT_CONFIRMED` marcando `PAID` ou disparando o aviso de recebimento.
- `creditCardToken`, dados de cartão, API keys ou segredos em logs/banco/documentação.
- Deploy que considera migrations aplicadas sem evidência real.
- Marcar um evento como recebido sem persistência ou confirmar sucesso de estorno sem o gateway.
- Um retry de timeout criar outro cliente/pagamento para a mesma operação.

## 6. Decisões tomadas na conversa

### 6.1. Significado dos eventos

- `PAYMENT_RECEIVED`: único evento que transiciona para `PAID`, define `paidAt` na primeira transição e enfileira uma única notificação para a escola.
- `PAYMENT_CONFIRMED`: persistir evento sanitizado como processado, sem alterar cobrança, `paidAt` ou notificação. Não é saldo disponível.
- `PAYMENT_OVERDUE`: somente `PENDING`/`OVERDUE`, nunca regride `PAID`.
- `PAYMENT_DELETED`: cancela somente cobrança em aberto/vencida, preserva `PAID`/`REFUNDED`.
- `PAYMENT_REFUNDED`: permitido de `PAID`; outras origens vão para conciliação manual.
- O envio continua `at least once`: o ID do evento e o efeito por cobrança são idempotentes.

#### 6.1.1. Cobertura mínima necessária (revisão após análise de estornos/chargeback)

Apenas `PAYMENT_RECEIVED` e `PAYMENT_CONFIRMED` **não são suficientes**. Eles cobrem recebimento, mas não vencimento, cancelamento de boleto, ciclo de estorno nem chargeback.

| Evento | Quando é necessário | Comportamento exigido |
|---|---|---|
| `PAYMENT_RECEIVED` | sempre | `PAID` + `paidAt` na primeira transição + uma notificação |
| `PAYMENT_CONFIRMED` | sempre | somente telemetria; não altera cobrança nem avisa |
| `PAYMENT_OVERDUE` | sempre | `PENDING`/`OVERDUE`; nunca regride `PAID` |
| `PAYMENT_DELETED` | sempre | cancela somente cobrança em aberto/vencida |
| `PAYMENT_BANK_SLIP_CANCELLED` | se boleto estiver habilitado | cancela boleto em aberto/vencido; a UI impede nova tentativa de pagamento do mesmo registro |
| `PAYMENT_REFUND_IN_PROGRESS` | se houver estorno | `Refund=PROCESSING`; preserva `PAID`/`PARTIALLY_REFUNDED`; não declara devolução concluída |
| `PAYMENT_REFUNDED` | se houver estorno integral | `Refund=DONE` e `Charge=REFUNDED`, após validar o estorno correspondente |
| `PAYMENT_PARTIALLY_REFUNDED` | obrigatório pela retenção de 10% após 7 dias | `Refund=DONE` para o item correspondente e `Charge=PARTIALLY_REFUNDED`, registrando valor devolvido/retido; se os parciais completarem o total, transiciona para `REFUNDED` |
| `PAYMENT_REFUND_DENIED` | se houver estorno | `Refund=FAILED`, preserva `PAID`/`PARTIALLY_REFUNDED`, motivo sanitizado em alerta para retry/conciliação |
| `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED` | se cartão estiver habilitado | não marca pago; registra `UNMATCHED` e orienta admin a cancelar/gerar nova cobrança |
| `PAYMENT_CHARGEBACK_REQUESTED` | se cartão estiver habilitado | registra `chargebackStatus=REQUESTED` e alerta; não muda `ChargeStatus` automaticamente |
| `PAYMENT_CHARGEBACK_DISPUTE` | se cartão estiver habilitado | registra `chargebackStatus=IN_DISPUTE` e mantém histórico/motivo para análise manual |
| `PAYMENT_AWAITING_CHARGEBACK_REVERSAL` | se cartão estiver habilitado | registra `chargebackStatus=REVERSED`; não recria `paidAt` nem gera novo aviso de pagamento |

`PAYMENT_UPDATED`, `PAYMENT_RESTORED` e demais eventos não mapeados ficam como telemetria/revisão (`UNMATCHED` quando exigirem mudança local), nunca provocam exceção nem alteração implícita de dinheiro.

**Estorno:** o retorno HTTP do endpoint de refund não prova, sozinho, que o dinheiro foi devolvido. O array `refunds` e os itens `DONE` são a referência de conciliação; `PENDING`/`CANCELLED` não contam como devolvidos. Preservar múltiplos itens/histórico quando o gateway os retornar. A retenção de 10% torna `PAYMENT_PARTIALLY_REFUNDED` obrigatório no projeto.

**Modelo de estornos:** adicionar `PARTIALLY_REFUNDED` ao enum `ChargeStatus`, com transições `PAID → PARTIALLY_REFUNDED`, `PARTIALLY_REFUNDED → REFUNDED` (quando a soma dos estornos `DONE` completar o valor) e `REFUNDED` terminal. `Refund.chargeId` deixa de ser único para preservar vários estornos parciais; `asaasRefundId` passa a ser a chave de idempotência. Uma segunda solicitação manual continua bloqueada pela regra do negócio, mas eventos parciais distintos do gateway são preservados. `REFUND_IN_PROGRESS`/`REFUND_DENIED` não apaga estornos anteriores nem muda o status acumulado.

**Chargeback:** `chargebackStatus` e `chargebackReason` são campos de risco separados do status financeiro. Não converter automaticamente chargeback em estorno nem apagar `paidAt`. Uma reversão posterior segue o evento `CONFIRMED`/`RECEIVED` correspondente, sem repetir efeitos. Enums são preservados como recebidos, inclusive valores desconhecidos.

### 6.2. Configuração do cliente Asaas

Como `AsaasClient` acrescenta `/v3` nos caminhos:

```dotenv
# produção
ASAAS_BASE_URL=https://api.asaas.com
# desenvolvimento/sandbox
ASAAS_BASE_URL=https://api-sandbox.asaas.com
```

Não configurar `/v3` na variável enquanto os paths continuarem iniciados por `/v3`.

Toda requisição envia `access_token` somente no backend, `Content-Type: application/json` e `User-Agent: DestakAutoescola/1.0`.

### 6.3. Webhook no painel de produção

- URL: `https://api.destak.com.br/api/v1/webhooks/asaas`.
- Menu: `Menu do usuário → Integrações → Webhooks → Criar Webhook`.
- `Enabled` ligado e `Interrupted` desligado (fila ativa).
- `Send Type`: `SEQUENTIALLY`, por haver dependência entre estados; idempotência continua obrigatória.
- Eventos obrigatórios: `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`, `PAYMENT_OVERDUE`, `PAYMENT_DELETED`, `PAYMENT_REFUND_IN_PROGRESS`, `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_DENIED`.
- Com boleto habilitado: incluir `PAYMENT_BANK_SLIP_CANCELLED`.
- Com cartão habilitado: incluir `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`, `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`.
- Auth Token: aleatório de 64 caracteres, 32–255 permitidos, sem espaços e nunca uma API Key.
- O mesmo token fica apenas na Railway e no campo Auth Token do Asaas.
- E-mail de alerta configurado com responsável real; logs em `Integrações → Logs de Webhooks`.

### 6.4. URLs de produção

```dotenv
APP_PUBLIC_URL=https://www.destak.com.br
API_PUBLIC_URL=https://api.destak.com.br
CORS_ORIGINS=https://www.destak.com.br,https://destak.com.br
VITE_API_URL=https://api.destak.com.br/api/v1
SITE_URL=https://www.destak.com.br
API_URL=https://api.destak.com.br/api/v1
```

Os domínios são os valores atualmente documentados; o responsável deve confirmar que possui e controla esse domínio antes de configurar DNS e Asaas.

`https://www.destak.com.br` deve estar no domínio comercial cadastrado em `Configurações da conta → Informações`, pois o retorno usa `callback.successUrl=/pagamento/:publicToken`. Retorno do navegador nunca confirma pagamento.

### 6.5. Payload e validação financeira

Persistir somente allowlist: `id`, `event`, `dateCreated`, `payment.id`, `externalReference`, `status`, `value`, `billingType`, datas relevantes e `invoiceUrl`.

Nunca persistir `creditCardToken`, objeto `creditCard`, segredos ou payload integral.

Antes de `PAID`, validar:

- `payment.status === "RECEIVED"`;
- `Math.round(payment.value * 100) === charge.amountCents`;
- `payment.billingType === charge.method`;
- `externalReference` presente deve coincidir exatamente;
- `payment.id` presente deve coincidir com o `asaasPaymentId` esperado quando já conhecido.

Divergência não altera cobrança: marca `UNMATCHED` e abre conciliação.

### 6.6. Retry e concorrência

Criar um worker para `FAILED` com `nextRetryAt <= now` e tentativas abaixo do limite. A aquisição deve ser atômica, usando estado `PROCESSING` com lease/timeout; uma entrega simultânea do mesmo evento não pode processar junto com o worker. Falhas voltam para `FAILED` com backoff sanitizado; sucesso segue a máquina de estados.

`UNMATCHED` exige conciliação manual, não retry cego. Eventos parados, mais antigos e falhas recorrentes devem aparecer no overview/admin.

### 6.7. Rede e IPs

Token sempre obrigatório. Se a infraestrutura restringir origem, usar allowlist adicional dos IPs oficiais de produção atualmente publicados:

- `52.67.12.206`
- `18.230.8.159`
- `54.94.136.112`
- `54.94.183.101`

Não usar a lista de produção como garantia para sandbox. Se houver Cloudflare/proxy, validar IP real e `trust proxy` antes de aplicar a regra.

## 7. Abordagens consideradas

1. **Conservadora por liquidação (escolhida):** somente `PAYMENT_RECEIVED` confirma e avisa. Mais segura e simples para o primeiro go-live; cartão pode demorar mais para avisar.
2. Aviso antecipado em `PAYMENT_CONFIRMED`: mais rápido para a escola, mas confirma antes da disponibilidade e pode ser temporário. Rejeitada pelo dono ao escolher A.
3. Troca imediata de credenciais sem concluir hardening: rejeitada porque deixa verificação de A4, privacidade, retry e recuperação incompletos.

## 8. Pacotes de implementação

### Pacote 0 — Fechar o trabalho financeiro em andamento

- Executar A4 até RED→GREEN na API e no browser: mesma chave/payload, mudança de payload, timeout, P2002, CPF, estágios e reconciliação.
- Implementar A5 com testes: `DONE`/`PROCESSING` bloqueiam duplicidade; `FAILED` reutiliza o mesmo refund; antes de repetir resultado incerto, consultar gateway; falha mantém o status anterior. Resposta `PENDING` não marca `DONE`; evento/item `DONE` define `REFUNDED` ou `PARTIALLY_REFUNDED` conforme valor acumulado.
- Rodar toda a suíte financeira, typecheck e lint antes de alterar a política de eventos.

### Pacote 1 — Semântica e segurança do webhook

- Alterar `PAYMENT_CONFIRMED` para telemetria sem `PAID`.
- Implementar `REFUND_IN_PROGRESS`/`REFUND_DENIED` sem concluir estorno; `REFUNDED` e `PARTIALLY_REFUNDED` somente após validar o item de estorno.
- Implementar cancelamento automático de registro de boleto e recusa de captura sem confundir com pagamento recebido.
- Adicionar `chargebackStatus`/`chargebackReason` e alertas de chargeback sem alterar `ChargeStatus` automaticamente.
- Sanitizar payload com allowlist e testar ausência explícita de `creditCardToken` e `creditCard`.
- Validar valor, método, status e referências antes da transição; em estornos, validar também item/status/valor.
- Criar worker `PROCESSING` com aquisição atômica/lease e testes worker × entrega simultânea.
- Adicionar `User-Agent` e teste de header.
- Alertas para `FAILED`, `RECEIVED` antigo e `UNMATCHED`.

### Pacote 2 — Deploy e configuração fail-safe

- Produção não sobe com JWT fraco/ausente, banco ausente, URLs HTTP/localhost, base sandbox ou chave `$aact_hmlg_`.
- `health` falha sem banco em produção.
- Adicionar `preDeployCommand` ao `railway.json` e validar em development antes de production.
- Corrigir runbook: base sem `/v3`, webhook com `/api/v1`, `VITE_API_URL` com `/api/v1`, seed e URLs atuais.
- Atualizar README desatualizado (versão/estado, conteúdo, políticas e fluxo de rebuild).
- Configurar CORS, cookies e domínio sem usar `SameSite=None` para contornar cross-site.

### Pacote 3 — Segurança de contas e administração

Concluir o Pacote B existente: `mustChangePassword` no servidor, `authVersion`, consulta atual de status/papel, revogação após troca/reset, refresh atômico, step-up para links de senha, comparação de tokens em tempo constante e validações de configuração/auditoria.

### Pacote 4 — UX e publicação operacional

Concluir o Pacote C existente: prévia correta de exclusão, `deletedAt`, rótulos, destaque de planos, revalidação pública sem rebuild manual, formulários preservados, recursos independentes com retry, diálogos/gaveta acessíveis, feedback consistente, paginação e filtros.

### Pacote 5 — Privacidade, evidência e operação

Concluir o Pacote D existente: mídia de rascunho privada até consentimento, retenção, request IDs seguros, saúde operacional, E2E/axe/CI, CSP por ambiente, backups de 30 dias com restore testado e checklist assinado pelo responsável.

## 9. Rollout controlado do Asaas

### Fase A — Homologação sem cobrança real

1. Backup do banco de produção.
2. Migrations primeiro em development; typecheck/lint/test/build verdes.
3. Deploy em production sem `ASAAS_API_KEY`, mantendo checkout indisponível em vez de criar cobranças acidentais.
4. `/health` deve responder saudável apenas se banco e configuração estiverem válidos.
5. Configurar webhook e validar: sem token → 401; token correto + cobrança inexistente → `UNMATCHED`; repetição sem efeito duplicado.
6. Conferir logs no Asaas e na aplicação.

### Fase B — Operação real controlada

1. Cadastrar `ASAAS_API_KEY` de produção somente na Railway.
2. Criar plano de validação de baixo valor, não divulgado.
3. Criar Pix controlado e confirmar `asaasPaymentId`, `externalReference`, `invoiceUrl` e retorno.
4. Após pagamento, verificar `PAYMENT_RECEIVED`, `PAID` uma única vez e uma única notificação.
5. Repetir o evento e confirmar ausência de efeitos duplicados.
6. Testar timeout, falha e reprocessamento antes de abrir tráfego.
7. Validar cartão separadamente, com operação autorizada de baixo valor e estorno dentro de 7 dias.

### Fase C — Liberação gradual e contingência

- Abrir Pix, depois boleto e então cartão.
- Acompanhar logs, fila local, estados intermediários e conciliação diariamente no início.
- Para pausar novas cobranças, remover `ASAAS_API_KEY`; manter webhook para receber/conciliar operações antigas.
- Não apagar eventos nem trocar o token durante incidente.

## 10. Demais bloqueios de go-live

- Evolution de produção com credenciais próprias e instância real conectada; credenciais de outro projeto nunca sobem.
- Supabase de produção com RLS aplicado, mídia consentida, backup/PITR e restauração comprovada.
- Conteúdo real Q-17: logo, fotos, textos, preços, telefone, endereço e CNPJ.
- CSP com `connect-src` limitado à API/Supabase reais.
- CI/E2E cobrindo checkout → webhook → pago → estorno → exclusão e refresh/roles.
- Rotação de todas as credenciais que circularam em teste, sem registrá-las no plano.

## 11. Critérios de aceite

### Automatizados

- `PAYMENT_CONFIRMED` não altera cobrança nem gera aviso.
- `PAYMENT_RECEIVED` válido marca `PAID` e gera exatamente uma notificação.
- `PAYMENT_PARTIALLY_REFUNDED` conclui a devolução parcial com `PARTIALLY_REFUNDED` e histórico preservado; soma de parciais completa vira `REFUNDED`; `REFUND_IN_PROGRESS` e `REFUND_DENIED` nunca marcam devolução concluída.
- `PAYMENT_BANK_SLIP_CANCELLED` impede pagamento de boleto cujo registro foi cancelado.
- Chargeback registra risco/motivo sem apagar pagamento nem repetir notificação na reversão.
- Valor/método/status/referência divergentes nunca marcam `PAID`.
- Payload salvo não contém `creditCard`, `creditCardToken` ou segredos.
- Retry e entrega simultânea não executam o mesmo efeito duas vezes.
- A4/A5 e suítes financeiras verdes; typecheck/lint/build/E2E verdes.
- `User-Agent` presente e `ASAAS_BASE_URL` não gera `/v3/v3`.
- Produção rejeita boot com configuração insegura.

### Manuais/evidenciados pelo responsável

- Webhook de produção cadastrado com URL correta, eventos e token iguais.
- Domínio comercial cadastrado no Asaas e retorno funcionando.
- Operação real controlada confirmada no Asaas, banco e notificação.
- Retry e reconciliação demonstrados sem nova cobrança.
- Restore de backup demonstrado.
- Conteúdo real, RLS, Evolution e CSP verificados.

## 12. Decisões deixadas ao builder (não alteram a regra escolhida)

- Nomes internos dos métodos/classes do worker e do sanitizador, seguindo o padrão existente.
- Campos mínimos adicionais de lease em `WebhookEvent`, mantendo migration aditiva.
- Migration para `PARTIALLY_REFUNDED`, multiplicidade de `Refund.chargeId` e unicidade de `asaasRefundId`, sem apagar histórico existente.
- Métricas exibidas no overview sem expor PII.
- Se a revalidação pública usará apenas cliente stale-while-revalidate ou também rebuild programado para SEO.

## 13. Fontes oficiais consultadas

- Autenticação/base/chaves/User-Agent: https://docs.asaas.com/docs/autentica%C3%A7%C3%A3o-1
- Criar webhook pela aplicação: https://docs.asaas.com/docs/criar-novo-webhook-pela-aplicacao-web
- Receber/persistir/responder eventos: https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook
- Eventos de cobrança: https://docs.asaas.com/docs/webhook-para-cobrancas
- Tipos de envio: https://docs.asaas.com/docs/tipos-de-envio
- IPs oficiais: https://docs.asaas.com/docs/ips-oficiais-do-asaas
- Redirecionamento: https://docs.asaas.com/docs/redirecionamento-apos-o-pagamento
- Estornos e conciliação: https://docs.asaas.com/docs/estornos
- Endpoint de estorno parcial/integral: https://docs.asaas.com/reference/estornar-cobranca
- Chargeback: https://docs.asaas.com/docs/chargeback
- Preparação para produção: https://docs.asaas.com/docs/prepara%C3%A7%C3%A3o-para-produ%C3%A7%C3%A3o
