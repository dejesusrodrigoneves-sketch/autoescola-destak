# Payment-to-Student WhatsApp Flow — Design Doc

> Data: 2026-12-10 · Status: aguardando aprovação
> Decisões do dono: mensagem para aluno E escola; link só para quem paga plano; todos os dados obrigatórios no checkout; link de 24h (depois, falar com a escola); endereço completo vai para o Student (Opção A); consentimento LGPD capturado e guardado.

## Intent & Why

Hoje o aviso de pagamento confirmado vai **só para a escola** e não contém link de acesso; a baixa no balcão (`markPaid`) **não notifica ninguém**; quem paga pelo site **não ganha conta**. O fluxo desejado é:

1. Aluno entra no site → paga um plano → recebe no WhatsApp a confirmação do pagamento **com o link de acesso à plataforma**, e a escola recebe o dossiê do pagamento.
2. Admin cadastra o aluno → dá baixa no pagamento no balcão → o aluno recebe a mesma confirmação com link, e a escola também.

## Goals

1. `enqueuePaymentConfirmed` passa a enfileirar **duas** mensagens por cobrança PAID: escola (template atual, sem mudança de conteúdo) e aluno (novo template com link).
2. Pagamento de **charge de plano** sem `studentId` auto-cria `User(STUDENT)` + `Student` a partir dos campos `buyer*` da Charge, idempotente por CPF.
3. Link de primeiro acesso (`/primeiro-acesso?token=...`, 24h, uso único — mecanismo já existe em `AuthService.createPasswordLink`) gerado automaticamente no momento da confirmação e embutido na mensagem ao aluno.
4. Baixa no balcão (`AdminChargesService.markPaid`) percorre exatamente o mesmo caminho (transação + outbox + flush), sem duplicar se o webhook também chegar (dedupeKey).
5. Consentimento de WhatsApp (LGPD): capturado no checkout público (checkbox) e no cadastro do admin (toggle), gravado com prova temporal (`consentWhatsappAt`).
6. Endereço completo + nascimento passam a ser **obrigatórios no checkout** e são persistidos no `Student` criado/pago (Opção A).
7. Testes unitários cobrindo cada regra nova antes da implementação (TDD).

## Non-Goals

- Mensagens de refund/chargeback/overdue (fora deste escopo).
- Redesenho do template da escola (permanece como está, editável via SiteSetting).
- Envio de senha por WhatsApp (proibido pela decisão vigente: só link).
- Reengenharia do cron/outbox (contrato atual preservado).

## Anti-Goals

- Enviar ao aluno sem consentimento registrado — nunca.
- Link exposto em log, audit trail ou resposta HTTP além do necessário.
- Conta duplicada por re-pagamento do mesmo CPF.
- Quebrar os specs existentes do outbox (`notifications.queue.spec.ts`, `notifications.payment.spec.ts`).

## Constraints

- Prisma 6 / PostgreSQL Supabase; migrations aditivas sempre (padrão do projeto).
- Outbox: INSERT na MESMA transação da mudança de status; envio assíncrono pelo `@Cron`/`processPending`.
- `NotificationLog.dedupeKey` é única — duas mensagens por charge exigem chaves distintas.
- Token FIRST_ACCESS: hash no banco (`hashToken`), `expiresAt = now+24h`, uso único (mecanismo existente).
- LGPD: consentimento default false; `consentWhatsappAt` grava o quando; checkout continua registrando aceite dos termos (termsVersion/IP).
- API pública do site não pode retornar erro 5xx se a notificação falhar — notificação nunca bloqueia o fluxo financeiro (try/catch padrão do projeto).
- Locale pt-BR em toda copy nova.

## Decisões (How)

### D1 — Duas mensagens, dois dedupeKeys
```
payment-confirmed:<chargeId>:school   → destino school.whatsapp (conteúdo atual)
payment-confirmed:<chargeId>:aluno    → destino telefone do aluno (novo template)
```
`enqueuePaymentConfirmed(charge, tx)` chama internamente `enqueue` duas vezes. A mensagem ao aluno só é enfileirada se `student.consentWhatsapp === true`.

### D2 — Novo template do aluno
Default embutido (editável via SiteSetting `notify.payment_confirmed_aluno`):
```
✅ *Pagamento confirmado — Autoescola Destak*

Olá, {{nome}}! Recebemos seu pagamento de {{valor}} ({{forma}}) em {{data}}.
Protocolo: {{protocolo}}

🔑 Seu link de acesso (vale 24 horas):
{{link}}

Se o link expirar, fale com a autoescola para gerar um novo.
```
Variáveis: nome, valor, forma, data, protocolo, link. Renderizador atual já suporta `{{var}}` desconhecida com warn — nada muda nele.

### D3 — Vinculação/aluno automático no pagamento de plano
Nova função compartilhada `ensureChargeStudent(db, charge, tx?)`:
- Se `charge.studentId` existe → retorna o Student (+ user) existente.
- Senão, se `charge.kind === "PLAN"` → cria User/Student com dados da Charge:
  - **CPF é a chave de identidade**: se `Student.cpf` já existe, vincula `charge.studentId` ao existente e não cria nada.
  - Email: usa buyerEmail se livre; colisão com outro usuário → placeholder `cpf-<digits>@sem-email.destak.local` (nunca exposto ao aluno) + warn.
  - `phone` = buyerPhone, `birthDate` = buyerBirthDate, endereço completo (D6).
  - `consentWhatsapp = true` somente se o aceite veio pelo checkout (D5).
  - `status PENDING` + `mustChangePassword true` + senha `pending-first-access` (mesmo padrão de students.service).
- Charges `kind=EXTRA` sem studentId → defensivo: pula criação.

Idempotência: UNIQUE de `Student.cpf` + busca prévia; corrida resolvida por `P2002` → relê por CPF.

### D4 — Geração do link no mesmo commit financeiro
Extrair `issueFirstAccessToken(tx, userId): Promise<{url}>` no AuthService (refator mínimo: corpo atual aceita client de transação opcional). Chamado dentro da transação que marca PAID, junto com o enqueue. URL = `${APP_PUBLIC_URL}/primeiro-acesso?token=...` (24h, uso único — inalterado).

- Re-pagamento (nova charge do mesmo aluno): token NOVO é emitido e enfileirado; tokens antigos seguem válidos até expirar — aceitável (uso único limita dano).

### D5 — Consentimento LGPD nos dois canais
- **Checkout web**: checkbox obrigatório "Aceito receber confirmações e avisos da autoescola por WhatsApp" (default desmarcado) + campo `consentWhatsapp: boolean` no DTO/serviço; sem aceite → 400 (dono pediu obrigatório junto com todos os dados). Aceite grava `consentWhatsapp=true, consentWhatsappAt=now` no Student criado (D3).
- **Admin cadastrar aluno**: toggle "Consente WhatsApp (LGPD)" no form `AdminStudents`; `CreateStudentDto.consentWhatsapp?: boolean` gravado com timestamp.
- **Cadastro existente**: `UpdateStudentDto.consentWhatsapp` já funciona — garantir toggle na UI de detalhe do aluno (verificar AdminStudentDetail; se não houver, adicionar).

### D6 — Schema (migration aditiva única)
```prisma
model Student {
  address           String?
  addressNumber     String?
  addressComplement String?
  province          String?
  city              String?
  state             String?
  postalCode        String?
}
```
Migration aditiva. Preenchimento: auto-criação D3 (copiado da Charge) e admin (DTO `address?...` opcionais). Checkout torna birthDate/address/addressNumber/province/city/state/postalCode **obrigatórios** (CEP validação `\d{5}-?\d{3}`).

### D7 — markPaid do balcão dispara o fluxo
`AdminChargesService.markPaid` passa a:
1. Dentro de `$transaction`: update status/paidAt → `ensureChargeStudent` → `issueFirstAccessToken` → `enqueuePaymentConfirmed(charge-completo, tx, { accessUrl })`.
2. Após commit: `void this.notifications.processPending().catch(log)` (fire-and-forget, igual lessons.service).
3. Select da charge expandido para os campos usados pelos templates.
Dependências injetadas: NotificationsService + link issuer no módulo admin (se circularidade, mover `issueFirstAccessToken` para serviço próprio `AccessLinkService`).

### D8 — Webhook faz o mesmo caminho
No ramo `transition.status === "PAID"` do webhook.service: `ensureChargeStudent` + `issueFirstAccessToken` ANTES do `enqueuePaymentConfirmed(charge, tx)`; body da mensagem-aluno recebe `link`. Assinatura de `enqueuePaymentConfirmed` ganha parâmetro opcional `{ accessUrl?: string }` (spec atual de teste não quebra: campo extra é opcional).

### D9 — Escola recebe mesmo template de hoje
Sem mudança em variáveis/conteúdo da mensagem da escola; apenas a dedupeKey ganha sufixo `:school` (atualizar spec do payment que aserta `payment-confirmed:charge-1` → novo assert cobre as duas chaves).

## Riscos

| Risco | Mitigação |
|-------|-----------|
| Corrida webhook × markPaid criando 2 contas | UNIQUE(cpf) + catch P2002 + relê |
| Email colide com User de outro papel | placeholder derivado do CPF + warn |
| Tokens novos a cada re-pagamento poluindo tabela | aceito; expiração 24h + uso único |
| Quebrar specs existentes do outbox | specs atualizadas no mesmo TDD-cycle das mudanças |
| Checkout mais rígido reduz conversão | decisão explícita do dono |

## Fases macro (detalhe no plano)

1. Schema + migration (endereço no Student).
2. NotificationsService: 2 mensagens + template aluno + parâmetro accessUrl.
3. ensureChargeStudent + issueFirstAccessToken (AuthService/AdminCharges/Webhook).
4. markPaid wired + processPending.
5. Webhook wired.
6. Checkout obrigatórios + consentimento (API + web).
7. Admin form: consentimento + endereço.
8. Atualização das specs afetadas + verificação total (tsc/test/build api+web).
