# Plano: Asaas Sandbox → Produção + Evolution API Webhooks (Produção e Desenvolvimento)

**Data:** 2026-12-10  
**Autor:** Lead Agent  
**Status:** **Aprovado** — Implementação iniciada

---

## 1. Contexto e Objetivo

Migrar a integração Asaas do **sandbox** para **produção**, mantendo ambiente de desenvolvimento funcional, e implementar **Evolution API webhooks** para notificar via WhatsApp a cada pagamento confirmado, enviando:

- Nome de quem pagou
- Valor pago
- Forma de pagamento (Pix/Boleto/Cartão)
- Telefone do pagador (formato: armazenar `5521999999999`, exibir `+55 21 99999-9999`)
- CPF do pagador
- Data de nascimento
- Endereço completo

---

## 2. Estado Atual (verificado no código)

| Componente | Estado |
|---|---|
| Cliente Asaas (`asaas.client.ts`) | Configurado com `ASAAS_BASE_URL` (sandbox/prod), header `access_token`, `User-Agent: DestakAutoescola/1.0` |
| Webhook Asaas | `POST /api/v1/webhooks/asaas` valida `asaas-access-token`, idempotente por `eventId`, outbox `NotificationLog`, testes verdes |
| Webhook Evolution | **Não implementado** — apenas simulação local sem `EVOLUTION_*` |
| Validação produção | `production-env.ts` bloqueia boot com sandbox/chave errada em produção |
| Health check | Guard de schema (`/health` retorna 503 se `User.authVersion` ausente) |
| Runbook | `docs/ops/asaas-production.md` e `docs/ops/railway-setup.md` (precisam ajuste) |

---

## 3. Requisitos da Evolution API (WhatsApp)

**Evolution API** é um servidor auto-hospedado que expõe API REST para WhatsApp via baileys.

### Endpoints relevantes
- `POST /instance/create` — cria instância
- `POST /instance/connect/{name}` — gera QR code
- `GET /instance/connectionState/{name}` — estado da conexão
- `POST /message/sendText/{name}` — envia mensagem de texto
- `POST /webhook/set/{name}` — configura webhook de recebimento (não usado aqui)

### Autenticação
- Header `apikey` (não query param)
- Instância única por ambiente (produção/desenvolvimento)

### Envio de mensagem de texto
```http
POST /message/sendText/{instanceName}
Content-Type: application/json
apikey: <EVOLUTION_API_KEY>

{
  "number": "5511999999999",
  "text": "Mensagem...",
  "delay": 1000
}
```

---

## 4. Dados necessários por pagamento (já disponíveis no webhook Asaas)

| Campo | Origem no payload Asaas |
|---|---|
| Nome do pagador | `payment.buyerName` / `charge.buyerName` |
| Valor pago | `payment.value` (centavos → reais) |
| Forma de pagamento | `payment.billingType` (PIX/BOLETO/CREDIT_CARD) |
| Telefone | `payment.mobilePhone` / `charge.buyerPhone` (formato 551199999999) |
| CPF | `payment.cpfCnpj` / `charge.buyerCpf` (somente dígitos) |
| Data de nascimento | `payment.birthDate` / `charge.birthDate` (se disponível) |
| Endereço | `payment.address` / composição de `address`, `addressNumber`, `complement`, `province`, `postalCode` |

> **Nota:** O webhook Asaas já recebe `buyerName`, `buyerCpf`, `buyerPhone`, `buyerEmail`, `buyerPhone`, `payment.billingType`, `payment.value`, `payment.dueDate`, `payment.status`, `payment.dateCreated`, `payment.invoiceUrl`, `payment.bankSlipUrl`, `payment.pixPayload`, `payment.creditCard` (se cartão), `payment.installmentCount`, `payment.installmentValue`, `payment.description`, `payment.externalReference`, `payment.customer` (com `name`, `email`, `phone`, `mobilePhone`, `cpfCnpj`, `address`, `addressNumber`, `complement`, `province`, `postalCode`, `city`, `state`, `country`, `birthDate`).

---

## 5. Plano de Implementação (Fases)

### Fase 0 — Preparação (Pré-requisitos)
- [x] Conta Evolution API em produção rodando (Railway/VPS)
- [x] Instância `destak-prod` criada e conectada (QR code lido)
- [x] Instância `destak-dev` criada e conectada (dev)
- [ ] `EVOLUTION_BASE_URL` e `EVOLUTION_API_KEY` configurados por ambiente
- [ ] Variáveis no Railway:
  - `EVOLUTION_BASE_URL=https://evo.destak.com.br` (prod) / `http://localhost:8080` (dev)
  - `EVOLUTION_API_KEY_PROD` / `EVOLUTION_API_KEY_DEV`
  - `EVOLUTION_INSTANCE_PROD=destak-prod`
  - `EVOLUTION_INSTANCE_DEV=destak-dev`

### Fase 1 — Serviço Evolution Client (novo arquivo)
**Arquivo novo:** `apps/api/src/notifications/evolution.client.ts`
- Métodos: `sendText(to, text)`, `getInstanceState()`, `createInstance()`, `connectInstance()`, `setWebhook()`
- Tratamento de erros, retry, timeout, logs
- Mock para testes sem Evolution rodando

### Fase 2 — Serviço de Notificação de Pagamento (extensão)
**Arquivo:** `apps/api/src/notifications/payment-notification.service.ts`
- Recebe `charge` + `payment` do webhook Asaas
- Monta mensagem formatada com todos os campos obrigatórios
- Chama `evolutionClient.sendText(to, text)`
- Idempotência: chave `payment-notification:{chargeId}:{event}` no Redis/DB
- Log de sucesso/falha em `NotificationLog`

### Fase 3 — Integração no Webhook Asaas
- No `WebhookService.process()`, após confirmar `PAYMENT_RECEIVED`/`PAYMENT_CONFIRMED`:
  - Buscar `charge` completa com relacionamentos
  - Chamar `paymentNotificationService.sendPaymentConfirmation(charge, payment)`
  - Não bloquear resposta do webhook (assíncrono, fire-and-forget com retry)

### Fase 4 — Configuração de Ambiente
**Variáveis por ambiente:**

| Variável | Desenvolvimento | Produção |
|---|---|---|
| `EVOLUTION_BASE_URL` | `http://localhost:8080` | `https://evo.destak.com.br` |
| `EVOLUTION_API_KEY` | `dev-key` | `prod-key` |
| `EVOLUTION_INSTANCE` | `destak-dev` | `destak-prod` |
| `EVOLUTION_WEBHOOK_URL` | `http://localhost:3000/api/v1/webhooks/evolution` | `https://api.destak.com.br/api/v1/webhooks/evolution` |

### Fase 5 — Testes e Validação
- Testes unitários: formatação da mensagem, idempotência, tratamento de erro
- Teste de integração: sandbox Asaas + Evolution dev → mensagem WhatsApp recebida
- Teste E2E: checkout Pix → webhook Asaas → Evolution → WhatsApp recebido com **todos os 7 campos**
- Validação de campos: todos os 7 campos presentes e formatados

---

## 6. Formato da Mensagem WhatsApp (template)

```
✅ *Pagamento Confirmado*

👤 *Cliente:* {nome}
💰 *Valor:* R$ {valor}
💳 *Forma:* {PIX|BOLETO|CARTÃO} {parcelas}x
📱 *Telefone:* {telefone_formatado}
📄 *CPF:* {cpf_formatado}
🎂 *Nascimento:* {dd/mm/yyyy}
📍 *Endereço:* {logradouro}, {numero} - {bairro}, {cidade}/{UF} - {cep}

📄 *Referência:* {externalReference}
📅 *Data:* {data_hora_brasilia}
```

- Usar `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })` para valor
- CPF/Telefone formatados com máscara
- Data/hora em timezone `America/Sao_Paulo`
- Telefone: armazenar `5521999999999` (com 55), exibir `+55 21 99999-9999`

---

## 7. Checklist de Go-Live (Evolution + Asaas)

- [ ] Conta Evolution prod rodando, instância `destak-prod` conectada (QR lido)
- [ ] `EVOLUTION_BASE_URL=https://evo.destak.com.br`, `EVOLUTION_API_KEY` prod, `EVOLUTION_INSTANCE=destak-prod` na Railway prod
- [ ] Instância `destak-dev` conectada no dev
- [ ] Webhook Asaas prod: URL `https://api.destak.com.br/api/v1/webhooks/asaas`, eventos de pagamento, token sincronizado
- [ ] Teste E2E: checkout Pix → webhook Asaas → Evolution → WhatsApp recebido com **todos os 7 campos**
- [ ] Logs: `NotificationLog` com status `SENT`/`FAILED`, `evolutionMessageId` salvo
- [ ] Rollback: remover `EVOLUTION_API_KEY` para desligar notificações sem derrubar pagamentos

---

## 8. Próximos Passos (após aprovação)

1. Aprovação deste plano
2. Criação do `evolution.client.ts` + testes
2. `payment-notification.service.ts` + testes
3. Integração no `webhook.service.ts` (disparo assíncrono)
3. Configuração de variáveis no Railway (dev/prod)
4. Testes de integração sandbox + Evolution dev
3. Deploy em staging → teste E2E completo
4. Go-live produção com rollback plan

---

## 8. Perguntas para Alinhamento (Respondidas)

1. **Evolution API já está rodando em produção?** ✅ Sim
2. **Endereço:** usar `address`, `addressNumber`, `complement`, `province`, `postalCode`, `city`, `state` do `customer` Asaas? ✅ Sim
3. **Data de nascimento:** vem do `birthDate` do `customer`? ✅ Sempre presente
4. **Formato telefone:** armazenar `5521999999999` (com 55), exibir `+55 21 99999-9999` ✅
5. **Idempotência:** chave `payment-notification:{chargeId}:{eventType}` no Redis/DB ✅
6. **Processamento:** assíncrono com BullMQ/outbox ✅

---

**Plano aprovado. Iniciando implementação...**