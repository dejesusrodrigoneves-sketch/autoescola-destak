# Payment-to-Student WhatsApp Flow — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task inline. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quando um pagamento de plano é confirmado (webhook Asaas OU baixa no balcão), criar/ vincular a conta do aluno, gerar link de primeiro acesso (24h) e enfileirar duas mensagens WhatsApp via outbox: escola (dossiê atual) e aluno (confirmação + link, só com consentimento LGPD).

**Architecture:** Tudo dentro da transação financeira existente (webhook.service / charges.service.markPaid) usando um novo serviço compartilhado `PaymentProvisioningService` (ensureChargeStudent + issueFirstAccessToken) e o outbox `NotificationsService.enqueuePaymentConfirmed` estendido para dois destinos com dedupeKeys sufixadas. Checkout público passa a exigir dados completos + aceite de WhatsApp; Student ganha colunas de endereço (migration aditiva).

**Tech Stack:** NestJS 11, Prisma 6 (PostgreSQL/Supabase), Jest (api), React 19 + Vitest (web).

**Spec:** `docs/superpowers/specs/2026-12-10-payment-whatsapp-link-design.md`

## Global Constraints

- Migrations sempre aditivas; nome do diretório ordena depois de `20261210130000_charge_buyer_address` → usar `20261211120000_student_address`.
- Outbox: INSERT na mesma `$transaction`; envio fire-and-forget após commit (`void processPending().catch(log)`); notificação NUNCA pode quebrar o fluxo financeiro.
- dedupeKeys exatas: `payment-confirmed:<chargeId>:school` e `payment-confirmed:<chargeId>:aluno`.
- Link exato: `${APP_PUBLIC_URL ?? "http://localhost:5173"}/primeiro-acesso?token=<gerado>`; expira 24h; uso único (mecanismo `passwordResetToken`, purpose FIRST_ACCESS).
- CPF = chave de identidade do auto-cadastro; UNIQUE violation P2002 → relê por cpf (nunca duplica).
- Email colidente → placeholder `cpf-<digits>@sem-email.destak.local` + logger.warn.
- Consentimento default false; mensagem ao aluno só com `consentWhatsapp === true`; `consentWhatsappAt` gravado junto.
- Copy nova em pt-BR. Nenhum literal de cor no web (tema Cursor vigente).
- Gates por tarefa: `pnpm --filter @destak/api test <spec>` e, no fim, `tsc -p tsconfig.build.json --noEmit` + `pnpm --filter @destak/web test` + `pnpm -w build`.
- Sem commits até ordem do humano (mesma regra da sessão): cada "Commit" step vira marcação no ledger.

## Review Focus

- Webhook reprocessado (retry Asaas) sobre charge já PAID → esperar zero novas mensagens (transição noop não chega ao enqueue; dedupeKey protege ainda assim).
- Corrida markPaid × webhook PAYMENT_RECEIVED no mesmo instante → esperar UMA conta por CPF e ≤1 mensagem por destinatário por charge.
- Charge de plano paga por CPF que JÁ é aluno cadastrado pelo admin → esperar vínculo `charge.studentId` + link NOVO + mensagem ao telefone do cadastro (não da Charge).
- Aluno sem consentimento (cadastro antigo, flag false) → esperar mensagem só para a escola, nunca para o aluno.
- Checkout com campos novos ausentes/vazios (cliente antigo, curl direto) → esperar 400 com mensagem clara, sem criar Charge.

---

### Task 1: Schema — endereço no Student + migration

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (model Student, após linha `notes String?`)
- Create: `apps/api/prisma/migrations/20261211120000_student_address/migration.sql`

**Interfaces:**
- Produces: `Student.address/addressNumber/addressComplement/province/city/state/postalCode` (todos `String?`).

- [ ] **Step 1:** Adicionar as 7 colunas nullable ao model Student com comentário `/** Endereço coletado no checkout/matricula (LGPD: minimização — usado no aviso e contato). */`.
- [ ] **Step 2:** Criar `migration.sql`: 7× `ALTER TABLE "Student" ADD COLUMN "<col>" TEXT;` com header comentando que é aditiva (padrão `20261210130000_charge_buyer_address/migration.sql`).
- [ ] **Step 3 (usuário roda):** `pnpm --filter @destak/api exec prisma migrate deploy && pnpm --filter @destak/api exec prisma generate` — esperado: migration aplicada, client regenerado.
- [ ] **Step 4:** Ledger + gate: `pnpm --filter @destak/api exec tsc -p tsconfig.build.json --noEmit` → 0 erros.

---

### Task 2: NotificationsService — duas mensagens + template do aluno

**Files:**
- Modify: `apps/api/src/notifications/notifications.service.ts`
- Test: `apps/api/src/notifications/notifications.payment.spec.ts` (reescrever asserts) + novo bloco

**Interfaces:**
- Consumes: nada novo.
- Produces: `enqueuePaymentConfirmed(charge: PaymentConfirmedCharge, database?: DbClient, options?: { accessUrl?: string | null; student?: { phone?: string | null; consentWhatsapp?: boolean | null } | null }): Promise<void>`; constante exportável `PAYMENT_CONFIRMED_STUDENT_TEMPLATE`; SiteSetting key `notify.payment_confirmed_aluno`; templateVars ganham `link` (fallback `—`) quando há student+consent.

- [ ] **Step 1 (RED):** Reescrever `notifications.payment.spec.ts`:
```ts
// charge mock inclui buyerPhone "5521999998888"; options.student = { phone: "5521999998888", consentWhatsapp: true }, options.accessUrl = "http://x/primeiro-acesso?token=t"
it("enfileira escola e aluno com dedupeKeys distintas", async () => {
  // db.siteSetting devolve school.whatsapp + templates default
  await service.enqueuePaymentConfirmed(charge, undefined, { accessUrl, student });
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[0][0].data.dedupeKey).toBe("payment-confirmed:charge-1:school");
  expect(create.mock.calls[1][0].data.dedupeKey).toBe("payment-confirmed:charge-1:aluno");
  expect(create.mock.calls[1][0].data.destination).toBe("5521999998888");
  expect(create.mock.calls[1][0].data.body).toContain(accessUrl);
});
it("sem consentimento ou sem student: só a escola", async () => {
  await service.enqueuePaymentConfirmed(charge, undefined, { student: { phone: "5521999998888", consentWhatsapp: false } });
  expect(create).toHaveBeenCalledTimes(1);
});
it("student sem telefone válido pula mensagem do aluno", async () => { /* phone "123" → normalizePhoneBR null → 1 create */ });
```
Run: `pnpm --filter @destak/api test notifications.payment` → FAIL.
- [ ] **Step 2 (GREEN):** Implementar: manter bloco atual da escola mas dedupeKey `` `payment-confirmed:${charge.id}:school` ``; novo bloco após: se `options?.student?.consentWhatsapp` e `normalizePhoneBR(student.phone)` → template `templateFor("PAYMENT_CONFIRMED_ALUNO", db)` com default `PAYMENT_CONFIRMED_STUDENT_TEMPLATE` (copy da spec D2), vars `{nome, valor, forma, data, protocolo, link: options.accessUrl ?? "—"}`, destination = telefone normalizado, dedupeKey `` `...:aluno` ``, relatedType "Charge". Registrar `"PAYMENT_CONFIRMED_ALUNO"` no map de defaults de `templateFor`.
- [ ] **Step 3:** Run teste → PASS. Rodar suite completa api → 272+ novos verdes (queue.spec intocado).
- [ ] **Step 4:** Ledger.

---

### Task 3: PaymentProvisioningService — ensureChargeStudent + issueFirstAccessToken

**Files:**
- Create: `apps/api/src/payments/payment-provisioning.service.ts`
- Create: `apps/api/src/payments/payment-provisioning.service.spec.ts`
- Modify: `apps/api/src/payments/payments.module.ts` (provider + export)

**Interfaces:**
- Consumes: `Prisma.TransactionClient`, helpers `generateToken/hashToken` de `../auth/token.util`, `FIRST_ACCESS_HOURS` (redeclarar const 24 localmente para não importar AuthService).
- Produces:
```ts
type ProvisionedStudent = { id: string; userId: string; phone: string; consentWhatsapp: boolean };
async ensureChargeStudent(tx: Prisma.TransactionClient, charge: ChargeBuyerFields): Promise<ProvisionedStudent | null>
async issueFirstAccessToken(tx: Prisma.TransactionClient, userId: string): Promise<string> // url completa
```
`ChargeBuyerFields` = `{ id, kind, studentId?, buyerName, buyerCpf, buyerEmail, buyerPhone, buyerBirthDate, buyerAddress, buyerAddressNumber, buyerAddressComplement, buyerProvince, buyerPostalCode, buyerCity, buyerState, consentWhatsappFromCheckout?: boolean }`.

- [ ] **Step 1 (RED):** spec com db mock (`$transaction` não precisa — recebe tx mock):
  - charge `kind:"PLAN"`, sem studentId, CPF novo → cria User(role STUDENT, status PENDING, passwordHash "pending-first-access", mustChangePassword true) + Student(cpf, phone, birthDate, endereço completo, consentWhatsapp=true quando `consentWhatsappFromCheckout`) e faz `tx.charge.update({data:{studentId}})`; retorna aluno.
  - CPF já existe → NÃO cria; atualiza `charge.studentId`; retorna existente (telefone/consent do cadastro vencem).
  - `P2002` no create de Student → relê por cpf (corrida).
  - email colide (`tx.user.findUnique` retorna outro) → usa placeholder `cpf-<digits>@sem-email.destak.local`.
  - `kind:"EXTRA"` sem studentId → retorna null, nenhuma escrita.
  - `issueFirstAccessToken` → `tx.passwordResetToken.create` com `purpose:"FIRST_ACCESS"`, `expiresAt ≈ now+24h`, retorna `${base}/primeiro-acesso?token=<clear>` (token claro só no retorno).
Run → FAIL (módulo não existe).
- [ ] **Step 2 (GREEN):** implementar serviço `@Injectable()` (recebe nada além de tx nos métodos — stateless exceto Logger).
- [ ] **Step 3:** registrar/exportar em PaymentsModule. Run spec → PASS.
- [ ] **Step 4:** Ledger.

---

### Task 4: Webhook — PAID provisiona, vincula e enfileira os dois avisos

**Files:**
- Modify: `apps/api/src/payments/webhook.service.ts` (select L238-260 + ramo PAID L351-366)
- Modify: `apps/api/src/payments/payments.module.ts` (já importa NotificationsModule; adicionar PaymentProvisioningService ao constructor)
- Test: `apps/api/src/payments/webhook.service.spec.ts` (atualizar stub + asserts L125-132)

**Interfaces:**
- Consumes: Task 2 (`enqueuePaymentConfirmed(charge, tx, {accessUrl, student})`), Task 3 (`ensureChargeStudent`, `issueFirstAccessToken`).
- Produces: comportamento — no ramo `transition.status === "PAID"`: `const student = await provisioning.ensureChargeStudent(tx, charge)`; `const accessUrl = student ? await provisioning.issueFirstAccessToken(tx, student.userId) : null`; `await notifications.enqueuePaymentConfirmed({...charge, kind}, tx, { accessUrl, student })`. Select da charge ganha `kind: true, studentId: true, consentWhatsappFromCheckout` NÃO existe na tabela — ver Nota.

**Nota de contrato:** o aceite do checkout precisa chegar à transação do webhook. Adicionar em Task 6 a coluna `Charge.consentWhatsapp Boolean?` + `consentWhatsappAt DateTime?` (prova do aceite no momento da compra). No webhook, `consentWhatsappFromCheckout = charge.consentWhatsapp === true`. Incluir essas 2 colunas NA MIGRATION da Task 1 (ajustar Step 1/2: Student 7 cols + Charge 2 cols).

- [ ] **Step 1 (RED):** no spec, estender `notificationsStub.enqueuePaymentConfirmed` assert: after PAYMENT_RECEIVED of a PLAN charge, called with `(expect.objectContaining({id:"charge-1"}), tx, expect.objectContaining({ accessUrl: expect.stringContaining("/primeiro-acesso?token="), student: expect.objectContaining({ consentWhatsapp: true }) }))`. Mockar provisioning no db: `tx.student.findUnique → null`, `tx.user.create/student.create` resolves ids, `tx.passwordResetToken.create` ok. Novo caso: charge já com `studentId` → usa aluno existente (mock findUnique retorna), sem user.create.
Run → FAIL.
- [ ] **Step 2 (GREEN):** implementar no webhook.service (injetar `private readonly provisioning: PaymentProvisioningService`); envolver provision+enqueue em try/catch interno que LOGA e NÃO reverte a transição PAID? NÃO — outbox deve ser atômico com o PAID (decisão da spec). Regra final: falha em ensure/issue/enqueue REVERTER a transação → webhook retorna erro → Asaas reenvia. Manter atomicidade.
- [ ] **Step 3:** Run `pnpm --filter @destak/api test webhook` → PASS; suite completa → verde.
- [ ] **Step 4:** Ledger.

---

### Task 5: markPaid do balcão percorre o mesmo caminho

**Files:**
- Modify: `apps/api/src/admin/charges/charges.service.ts` (markPaid L210-239)
- Modify: `apps/api/src/admin/admin.module.ts` (imports AdminModule += PaymentsModule; payments.module exporta PaymentProvisioningService + Notification já exportado)
- Test: `apps/api/src/admin/charges/charges.service.spec.ts`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces: `markPaid` agora: `$transaction(async tx => { update charge (select full buyer fields + kind + studentId + consentWhatsapp); student = ensureChargeStudent(tx, charge); accessUrl = issueFirstAccessToken(tx, student.userId); enqueuePaymentConfirmed(charge, tx, {accessUrl, student}); audit.record(...) })` e após commit `void this.notifications.processPending().catch(() => undefined)`.

- [ ] **Step 1 (RED):** spec: `new AdminChargesService(prismaMock, auditMock, notificationsMock, provisioningMock)`; caso happy: tx mocks respondem; asserts: charge.update chamado 2× (status + studentId quando aplicável), enqueuePaymentConfirmed com options contendo accessUrl e student; processPending chamado; auditoria preservada. Caso EXTRA sem studentId: enqueue SEM options.student/accessUrl (só escola). Run → FAIL (constructor mudou).
- [ ] **Step 2 (GREEN):** implementar; injetar `NotificationsService` + `PaymentProvisioningService`; ajustar módulo (sem ciclo: PaymentsModule não importa AdminModule).
- [ ] **Step 3:** Run suite charges → PASS; suite api → verde.
- [ ] **Step 4:** Ledger.

---

### Task 6: Checkout API — dados obrigatórios + consentimento persistido

**Files:**
- Modify: `apps/api/src/payments/checkout.service.ts` (CheckoutInput + validações + charge.create)
- Modify: `apps/api/src/payments/checkout.controller.ts` (DTO: required birthDate/address/addressNumber/province/city/state/postalCode + `consentWhatsapp: boolean` @IsBoolean)
- Modify: schema + migration (Task 1 já criou `Charge.consentWhatsapp/consentWhatsappAt`)
- Test: `apps/api/src/payments/checkout.idempotency.spec.ts` (payload base atualizado) + novos casos

**Interfaces:**
- Produces: `CheckoutInput.birthDate/address/addressNumber/province/city/state/postalCode: string` (obrigatórios), `consentWhatsapp: boolean`; `sameCheckout` compara também consentimento; charge.create grava `consentWhatsapp: input.consentWhatsapp, consentWhatsappAt: input.consentWhatsapp ? new Date() : null`.

- [ ] **Step 1 (RED):** spec: payload omitindo `postalCode` → BadRequestException /`informe|obrigat/i`; payload com `consentWhatsapp:false` → 400 "É preciso aceitar…WhatsApp"; payload válido → charge.create contém consent true + address completo. Atualizar fixture do idempotency.spec. Run → FAIL.
- [ ] **Step 2 (GREEN):** DTO validators + checagens no service (CPF já validado; CEP regex `\d{5}-?\d{3}`; UF enum-like 2 letras maiúsculas; birthDate `yyyy-MM-dd` plausível). Mensagens pt-BR.
- [ ] **Step 3:** Run specs checkout → PASS. Ledger.

---

### Task 7: Checkout web — campos obrigatórios + checkbox WhatsApp

**Files:**
- Modify: `apps/web/src/routes/Checkout.tsx` (labels/remoção de "(opcional)", required, checkbox consentimento, payload keys `postalCode`,`consentWhatsapp`)
- Test: `apps/web/src/routes/Checkout.test.tsx` (novo assert do checkbox + submit bloqueado sem aceite)

- [ ] **Step 1 (RED):** test: render `/comprar/p1` com fetch stub; `expect(screen.getByRole("checkbox", { name: /whatsapp/i })).toBeInTheDocument()`; botão submit disabled até marcar ambos aceites. Run → FAIL.
- [ ] **Step 2 (GREEN):** UI Cursor-consistent: checkbox antes do submit ("Aceito receber confirmações e avisos por WhatsApp"), `disabled={submitting || !consentAccepted || !consentWhatsapp}`; remover texto "(opcional)" de CEP/e-mail permanece opcional? E-mail continua opcional (não pedido); CEP/nascimento/endereço viram `required`; payload inclui `postalCode` e `consentWhatsapp: true`.
- [ ] **Step 3:** `pnpm --filter @destak/web test Checkout` → PASS. Ledger.

---

### Task 8: Admin web — toggle consentimento + endereço no cadastro/detalhe

**Files:**
- Modify: `apps/api/src/admin/students/students.dto.ts` (CreateStudentDto += consentWhatsapp?, address?... opcionais; UpdateStudentDto já tem consent)
- Modify: `apps/api/src/admin/students/students.service.ts` (create grava consent+endereço com timestamp)
- Modify: `apps/web/src/routes/AdminStudents.tsx` (form novo aluno: toggle + campos endereço opcionais)
- Modify: `apps/web/src/routes/AdminStudentDetail.tsx` (confirmar toggle consentência visível; adicionar se ausente)

- [ ] **Step 1 (RED):** spec api: create com `consentWhatsapp:true` → student.create data contém `consentWhatsapp:true, consentWhatsappAt: expect.any(Date)` + endereço repassado. Run → FAIL.
- [ ] **Step 2 (GREEN):** dto+service; forms web com Field/Button do ui.tsx.
- [ ] **Step 3:** suites api+web → PASS. Ledger.

---

### Task 9: Verificação final integrada

- [ ] **Step 1:** `pnpm --filter @destak/api exec tsc -p tsconfig.build.json --noEmit` → 0 erros.
- [ ] **Step 2:** `pnpm --filter @destak/api test` → tudo verde.
- [ ] **Step 3:** `pnpm --filter @destak/web test` → 39+ verde.
- [ ] **Step 4:** `node apps\web\scripts\check-legacy-tokens.mjs` → OK.
- [ ] **Step 5:** `pnpm -w build` → sucesso.
- [ ] **Step 6:** Smoke manual (usuário): `dev:fast` API + web dev → checkout sandbox Asaas → conferir 2 NotificationLog (school/aluno) + mensagem com link funcional em `/primeiro-acesso`.
- [ ] **Step 7:** Decidir com o humano: commits + branch.
