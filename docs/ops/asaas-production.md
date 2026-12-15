# Runbook — Asaas em produção (go-live controlado)

Spec autoritativa: `docs/superpowers/specs/2026-11-28-asaas-production-design.md`.
Este documento **não contém segredos**. Credenciais ficam apenas na Railway e no painel do
provedor. Cada etapa externa tem **dono**, **evidência** e **critério de rollback**.

- **Dono geral:** responsável pela autoescola (executa dashboards, deploy e operação real).
- **Agente:** não declara etapas externas concluídas sem evidência colada pelo responsável.
- **Regra de ouro:** produção só é considerada ativa depois da Fase B com evidências.

Modelo de registro de evidência (preencher uma linha por validação):

| Data | Executor | Etapa | payment ID | externalReference | Resultado HTTP | Cobrança local | Notificações | Observação |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

---

## Fase 0 — Pré-requisitos (dono: responsável)

1. Confirmar que a autoescola **possui e controla** `destak.com.br` (DNS sob seu controle).
2. Cadastrar o domínio comercial no Asaas: **Configurações da conta → Informações** com
   `https://www.destak.com.br`. O retorno do navegador usa
   `/pagamento/:publicToken` e **nunca confirma pagamento**.
3. Gerar a API key de produção no painel Asaas e cadastrá-la **somente na Railway**
   (`ASAAS_API_KEY`), nunca em chat, frontend, documentos ou testes.
4. Confirmar variáveis de produção:

   ```dotenv
   ASAAS_BASE_URL=https://api.asaas.com
   APP_PUBLIC_URL=https://www.destak.com.br
   API_PUBLIC_URL=https://api.destak.com.br
   CORS_ORIGINS=https://www.destak.com.br,https://destak.com.br
   VITE_API_URL=https://api.destak.com.br/api/v1
   SITE_URL=https://www.destak.com.br
   API_URL=https://api.destak.com.br/api/v1
   # Opcional: habilita o callback da fatura hospedada (cartão). Deve ser o MESMO
   # hostname de APP_PUBLIC_URL e estar cadastrado no painel (seção Callback abaixo).
   # ASAAS_CALLBACK_DOMAIN=www.destak.com.br
   ```

5. Backup do banco de produção antes de qualquer migration. Evidência: data/hora e local do
   backup na tabela de evidências.

**Rollback da fase:** nenhuma cobrança existe ainda; basta não prosseguir.

---

## Callback da fatura hospedada (cartão de crédito)

O checkout envia `callback.successUrl` apenas para **CREDIT_CARD** (o pagador está dentro da
fatura hospedada e precisa voltar para `/pagamento/:publicToken`). **PIX e BOLETO não enviam
callback**: o Pix é pago no app do banco com o código exibido na nossa página, o boleto abre a
fatura por link, e a confirmação é por webhook + polling.

- **Exigência do Asaas:** com callback presente, o domínio da URL precisa estar cadastrado na
  conta. Sem cadastro, o gateway responde `400` com
  `Não há nenhum domínio configurado em sua conta. Cadastre um site em Minha Conta na aba Informações.`
- **Cadastro:** **Minha Conta → Informações** → cadastrar o domínio exatamente igual ao host de
  `APP_PUBLIC_URL` (ex.: `www.destak.com.br`).
- **Env opcional:** `ASAAS_CALLBACK_DOMAIN` (hostname, ex.: `www.destak.com.br`). **Ausente =
  callback desligado**; divergente do hostname de `APP_PUBLIC_URL` = desligado em runtime com
  warning (e a validação de produção **rejeita** a divergência no boot).
- **Rede de segurança:** se o Asaas rejeitar o POST por causa do callback, a API repete **uma
  única vez sem callback** — a cobrança é criada (o pagamento não é perdido); só o redirect
  automático fica degradado até o domínio estar cadastrado.
- Configure a env **antes do deploy** para não desligar silenciosamente um redirect que hoje
  funciona. Remover a env também desativa o caminho de retry (rollback simples).

---

## Fase A — Homologação sem cobrança real (dono: responsável)

1. Deploy em produção **sem `ASAAS_API_KEY`** (variável ausente). O checkout fica indisponível
   em vez de criar cobranças acidentais; o boot valida o restante do ambiente.
2. `GET /health` deve responder saudável apenas com banco e configuração válidos.
   Evidência: resultado HTTP na tabela.
3. Confirmar migration aplicada pelo `preDeployCommand`
   (`pnpm --filter @destak/api exec prisma migrate deploy`) no log do deploy.
4. Configurar o webhook no painel: **Menu do usuário → Integrações → Webhooks → Criar Webhook**:
   - URL: `https://api.destak.com.br/api/v1/webhooks/asaas`
   - **Enabled** ligado, **Interrupted** desligado (fila ativa).
   - **Send Type:** `SEQUENTIALLY` (há dependência entre estados; idempotência continua).
   - **Auth Token:** aleatório de 64 caracteres (32-255 permitidos, sem espaços; nunca a API
     key). O mesmo valor fica apenas na Railway (`ASAAS_WEBHOOK_TOKEN`) e neste campo.
   - E-mail de alerta com o responsável real.
   - Eventos obrigatórios: `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`, `PAYMENT_OVERDUE`,
     `PAYMENT_DELETED`, `PAYMENT_REFUND_IN_PROGRESS`, `PAYMENT_REFUNDED`,
     `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_DENIED`.
   - Com boleto habilitado: incluir `PAYMENT_BANK_SLIP_CANCELLED`.
   - Com cartão habilitado: incluir `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED`,
     `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`,
     `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`.
   - Não adicionar eventos sem suporte no código apenas por volume.
5. Se a infraestrutura restringir origem, usar allowlist adicional dos IPs oficiais de produção
   (não vale para sandbox): `52.67.12.206`, `18.230.8.159`, `54.94.136.112`, `54.94.183.101`.
   Atrás de proxy, validar IP real e `trust proxy` antes de aplicar a regra.
6. Validar com o webhook já cadastrado:
   - Sem token → **401**.
   - Token correto + cobrança inexistente → evento **UNMATCHED** (sem erro 500).
   - Repetir o mesmo evento → duplicata, **sem efeito novo**.
   - Conferir **Integrações → Logs de Webhooks** no Asaas e os logs da aplicação.
   Evidência: resultado HTTP, status do evento e contagem de efeitos na tabela.

**Rollback da fase:** desabilitar o webhook no painel. Nenhum dinheiro movimentado.

---

## Fase B — Operação real controlada (dono: responsável)

1. Cadastrar `ASAAS_API_KEY` de produção somente na Railway (redeploy).
2. Criar um plano de validação de **baixo valor**, não divulgado.
3. Criar um **Pix controlado** e confirmar `asaasPaymentId`, `externalReference`, `invoiceUrl`
   e o retorno do navegador.
4. Após pagar, verificar: `PAYMENT_RECEIVED` → `PAID` **uma única vez** e as **duas notificações**
   do outbox (escola + aluno — decisão D1 de 10/12/2026) sem duplicata. `PAYMENT_CONFIRMED` antes
   do `RECEIVED` não pode pagar nem avisar (é telemetria).
5. Repetir o evento e confirmar ausência de efeitos duplicados (cobrança e notificação).
6. Testar timeout, falha e reprocessamento pelo worker antes de abrir tráfego.
7. Validar cartão separadamente, com operação autorizada de baixo valor e estorno dentro de
   7 dias; validar boleto somente depois do Pix.
8. Registrar **Data, Executor, payment ID, externalReference, resultado HTTP, cobrança local e
   Notificações** de cada validação na tabela de evidências.

**Critério de saída:** todos os itens acima evidenciados, sem duplicidade e com reconciliação
conferida no Asaas × banco.

---

## Fase C — Liberação gradual e contingência

- Abrir **Pix**, depois **boleto**, então **cartão**, observando logs, fila local, estados
  intermediários e conciliação diariamente no início.
- **Rollback operacional:** para pausar novas cobranças, **remover `ASAAS_API_KEY`** da
  Railway. Manter webhook e token ativos para continuar recebendo/conciliando operações
  antigas. **Não apagar eventos nem trocar o token durante incidente.**
- Restore de backup: demonstrado e registrado (data, executor e resultado) antes da liberação
  ampla.

## Triagem de charges em RECONCILE

`RECONCILE` significa "falha do gateway em um ponto ambíguo": a cobrança pode ou não existir no
Asaas. Procedimento (vale também para os incidentes de 14/12/2026):

1. Listar as pendências:

   ```sql
   SELECT id, "externalReference", "gatewayError", "updatedAt"
   FROM "Charge" WHERE "gatewayState" = 'RECONCILE'
   ORDER BY "updatedAt" DESC;
   ```

2. Para cada uma, localizar o pagamento no Asaas pela correlação **`externalReference`**
   (`GET /v3/payments?externalReference=...` via painel ou API).
3. **Nunca criar nova cobrança** para "resolver" uma charge ambígua sem antes confirmar que
   nenhum pagamento foi criado no gateway (risco de cobrança duplicada).
4. Confirmado o estado no Asaas: atualizar o estado local (marcar pago/estornar conforme o
   gateway) ou cancelar a cobrança local se o gateway não tiver nada.

## Gate final manual (assinatura do responsável)

- [ ] Deploy sem `ASAAS_API_KEY` validado (`/health` e logs).
- [ ] Webhook de produção cadastrado com URL, eventos e token iguais ao ambiente.
- [ ] Domínio comercial cadastrado no Asaas e retorno funcionando.
- [ ] Operação real controlada confirmada no Asaas, no banco e na notificação.
- [ ] Retry e reconciliação demonstrados sem nova cobrança.
- [ ] Restore de backup demonstrado.
- [ ] Conteúdo real Q-17, RLS, Evolution de produção e CSP verificados.
- [ ] Credenciais que circularam em teste rotacionadas (sem registrá-las aqui).
