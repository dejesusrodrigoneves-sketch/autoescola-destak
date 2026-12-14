# SDD ledger — plan: docs/superpowers/plans/2026-12-10-payment-whatsapp-link.md

Modo: INLINE, sem commits (ordem do humano). Sandbox voltou a permitir escrita no workspace; approval prompts desativados pelo sistema nesta etapa.

- T1 complete: schema.prisma Student +7 cols endereço, Charge +consentWhatsapp/consentWhatsappAt; migration 20261211120000_student_address/migration.sql (9 ALTERs aditivos). PENDENTE usuário: `pnpm --filter @destak/api exec prisma migrate deploy && pnpm --filter @destak/api exec prisma generate`.
- T2 complete: notifications.service.ts — PAYMENT_CONFIRMED_STUDENT_TEMPLATE exportado, templateFor registra PAYMENT_CONFIRMED_ALUNO (SiteSetting notify.payment_confirmed_aluno), enqueuePaymentConfirmed(charge, db?, {accessUrl, student}) enfileira :school sempre e :aluno só com consentWhatsapp+telefone válido (normalizePhoneBR). Spec notifications.payment.spec.ts reescrita: 5 testes (2 msgs/keys, sem consent, sem options, fone inválido, P2002 nas 2 chaves).
- T3 complete: payment-provisioning.service.ts novo (ensureChargeStudent por CPF com P2002-retry, placeholder de email, kind!=PLAN→null; issueFirstAccessToken 24h na mesma tx, URL APP_PUBLIC_URL). Spec nova com 6 testes. PaymentsModule registra/exporta.
- T4 complete: webhook.service.ts select +kind/studentId/consentWhatsapp, construtor +provisioning, ramo PAID: ensure→issue→enqueue({accessUrl, student}) atômico (falha reverte PAID). Spec atualizada (stubs, assert 3º arg, caso EXTRA→só escola).
- T5 complete: charges.service.ts markPaid em $transaction (full select, ensure, issue, enqueue, audit) + processPending best-effort pós-commit; AdminModule importa PaymentsModule; specs charges.service.spec + refund.retry.spec atualizadas p/ novo construtor (4 args) + teste happy-path markPaid.
- T6 complete: CheckoutInput exige birthDate/address/addressNumber/province/postalCode/city/state + consentWhatsapp; validações no service (CEP regex, UF, data, mensagem pt-BR); charge.create grava consent*; sameCheckout compara consent; StoredCharge +consentWhatsapp. Controller DTO: campos required + consentWhatsapp @IsBoolean. Spec idempotency: fixture completa + 4 novos testes (sem consent WhatsApp→400, sem CEP→400, data inválida→400, grava consent+cep+birthDate).
- T7 complete: Checkout.tsx — estado consentWhatsapp, checkbox obrigatório (submit disabled sem os dois), CEP required e sem "(opcional)", payload +consentWhatsapp. Teste novo: checkbox visível e submit disabled.
- T8 complete: students.dto Create/Update +endereço/consent; students.service create+update gravam endereço e consentWhatsappAt; AdminStudents.tsx form com toggle LGPD + fieldset endereço; AdminStudentDetail já tinha toggle (verificado). Spec nova students.create.spec.ts (2 testes).
- T9 complete: gates executados pelo usuário — prisma migrate deploy + generate OK; tsc 0 erros; API 291/291 testes verdes (inclui payment-provisioning, webhook, charges, students.create); Web 40/40 testes verdes; check-legacy-tokens OK; build monorepo verde. Smoke script pronto para execução.

## Gates para rodar (usuário)
```bat
cd C:\Users\djesus\Desktop\destak
pnpm --filter @destak/api exec prisma migrate deploy
pnpm --filter @destak/api exec prisma generate
pnpm --filter @destak/api exec tsc -p tsconfig.build.json --noEmit
pnpm --filter @destak/api test
pnpm --filter @destak/web test
node apps\web\scripts\check-legacy-tokens.mjs
pnpm -w build
```
Esperado: tsc 0 erros · jest api verde (inclui payment-provisioning, payment, webhook, charges, students.create) · vitest web 40/40 · check-legacy OK · build verde.

## Smoke funcional sugerido
1. dev:fast API + web dev; checkout sandbox Asaas paga PIX → webhook PAYMENT_RECEIVED → NotificationLog com 2 linhas (:school/:aluno, aluno só se consent) → mensagem WhatsApp com link /primeiro-acesso?token=... válido 24h.
2. Admin: cadastra aluno com toggle WhatsApp → cobra → markPaid → mesma dupla de mensagens.
3. Re-pagamento mesmo CPF → mesma conta, link novo, sem duplicar conta.
