# SDD ledger — plan: docs/superpowers/plans/2026-11-24-financial-integrity.md

Setup: spec lida e alcançável; cinco tasks mapeadas.
Setup: Ruling: trabalho local na árvore atual, sem worktree e sem commits — decisão explícita do responsável ("eu faço qualquer git, apenas seguir projeto localmente por enquanto, sem commits também"); custo se incorreta: alterações ficam misturadas no working tree e rollback depende do responsável.
Setup: Ruling: comandos e testes serão executados pelo responsável — shell do agente indisponível (CreateProcessAsUserW Win32 2); custo se incorreta: uma task não pode ser marcada completa sem a saída real colada nesta sessão.
Setup: os scripts task-start/task-done/sdd-workspace e a skill TDD referenciada não estão disponíveis nesta instalação; seguir o mesmo contrato RED→GREEN manualmente, com ledger local e evidências de comandos.
Pre-flight: Task 1 produz transitionCharge + campos Prisma consumidos por Tasks 2–4; nenhum conflito encontrado.
Pre-flight: Task 2 produz enqueuePaymentConfirmed(charge, tx?) consumido por Task 3; tipo PaymentConfirmedCharge deve ser exportado pela implementação.
Pre-flight: Task 4 adiciona reconciliação Asaas usada antes de novas cobranças; Task 5 reutiliza getPayment já existente; nenhum conflito encontrado.
Task 1: teste RED escrito em apps/api/src/payments/charge-state.spec.ts (25 transições + 5 asserções do plano).
Task 1: tentativa do agente de rodar `pnpm --filter @destak/api test -- charge-state.spec.ts` falhou antes do pnpm por indisponibilidade do runner (CreateProcessAsUserW Win32 2). Nenhum resultado de Jest foi observado; Task 1 NÃO está completa e a implementação não foi iniciada.
Task 1: segunda tentativa, com escalada pontual aprovada pelo mecanismo da ferramenta, falhou com `spawn pwsh ENOENT`; o executável pwsh não está disponível no host. Continua sem evidência Jest e sem implementação.
Task 1: RED confirmado pelo responsável — Jest 1 suite falhou, 0 testes executados, `Cannot find module './charge-state'`; resultado corresponde exatamente ao Expected do plano.
Task 1: implementação criada (máquina pura + campos aditivos no schema + migration SQL). Aguardando execução GREEN e `prisma validate` pelo responsável; task ainda não completa.
Task 1: conferência estática migration↔schema concluída — 3 campos WebhookEvent, 2 NotificationLog e 3 Charge, com os mesmos defaults/opcionalidade e 2 índices únicos. Isso não substitui Jest/prisma validate.
Task 1: correção de expectativa narrativa — a suite contém 26 testes (25 da matriz + 1 agrupando as cinco asserções obrigatórias), não 30 como informado anteriormente; o plano não fixa quantidade, e nenhum comportamento foi alterado.
Task 1: complete (sem commit por decisão do responsável; tests: `pnpm --filter @destak/api test -- charge-state.spec.ts` → 1 suite PASS, 26/26 testes PASS; `cd apps/api && pnpm exec prisma validate` → schema válido). Aviso apenas cosmético sobre package.json#prisma antes do Prisma 7.
Task 2: iniciada; especificação de regressões RED em preparação.
Task 2: testes escritos em webhook.service.spec.ts e notifications.payment.spec.ts cobrindo DB ausente, duplicata final/FAILED, retry, payload inválido, transições proibidas, outbox transacional/dedupe e ausência de processPending. Aguardando saída RED; implementação ainda não alterada.
Task 2: preflight estático dos fixtures concluído — nenhuma URL, access_token, apikey ou credencial real nos novos testes; todos os efeitos externos continuam mockados. Nenhuma evidência Jest ainda.
Task 2: preflight de módulos concluído — PaymentsModule importa NotificationsModule e a única chamada de produção a enqueuePaymentConfirmed está no webhook; o parâmetro tx opcional não exige alteração de módulos. Nenhum conflito de interface adicional encontrado.
Task 2: RED confirmado pelo responsável — 2 suites falharam, 11 testes falharam e 5 passaram; inclui DB ausente retornando 200, duplicata FAILED ignorada, payload inválido, regressão de status e dedupe P2002 propagado.
Task 2: implementação aplicada — validação de payload, 503 sem banco, retomada de eventos, matriz de transição, transação cobrança+evento+outbox, dedupeKey e remoção do envio síncrono.
Task 2: Ruling: process() tipado como PrismaClient raiz — Prisma.TransactionClient não possui $transaction; custo se incorreta: chamada transacional aninhada ou erro de tipo, evitado mantendo transação apenas na borda do webhook.
Task 2: revisão estática pós-implementação confirmou ausência de processPending no webhook e uso do mesmo tx em enqueuePaymentConfirmed; aguardando Jest/prisma migrate/generate para concluir.
Task 2: complete (sem commit; `prisma migrate deploy` aplicou 20261124190000_financial_integrity com sucesso; `prisma generate` v6.19.3 OK; `pnpm --filter @destak/api test -- webhook.service.spec.ts notifications` → 4 suites PASS, 22/22 testes PASS).
Task 3: iniciada; testes de aquisição atômica, lease e produção sem simulação em preparação.
Task 3: suite notifications.queue.spec.ts criada com 6 cenários verificados estaticamente (concorrência, lease fresco/antigo, backoff, simulação dev e falha em produção). Aguardando execução RED; nenhuma implementação da fila alterada.
Task 3: RED confirmado pelo responsável — 1 suite falhou, 6/6 testes falharam: dois workers enviaram (2 em vez de 1), lease ausente, SENDING antigo não retomado, backoff sem sendingAt, simulação com rótulo errado e produção marcando envio simulado.
Task 3: implementação aplicada — processPending(now?) com updateMany condicional, incremento atômico, lease de 2 min, recuperação de SENDING, limpeza do lease em sucesso/erro e produção fail-closed sem Evolution.
Task 3: Ruling: NotificationsController permaneceu inalterado — processPending(now?) é retrocompatível com flush() e o comportamento de erro 503 já é propagado pelo Nest; custo se incorreta: nenhum contrato de rota alterado.
Task 3: revisão estática confirmou que processPending usa apenas o relógio injetado (`now`) em seleção, lease, envio e backoff; nenhum Date.now residual nesse fluxo. Aguardando Jest para concluir.
Task 3: complete (sem commit; `pnpm --filter @destak/api test -- notifications` → 4 suites PASS, 13/13 testes PASS; concorrência, lease fresco/antigo, backoff e simulação dev/prod verificados).
Task 4: iniciada; leitura dos fluxos atuais de checkout e preparação dos testes RED de idempotência/reconciliação.
Task 4: testes escritos para API (retry idêntico/alterado, estágios, timeout com reconciliação, P2002, CPF e filtro Asaas) e browser (estabilidade da chave por payload). Fixtures revisados para IDs únicos e referência externa aleatória. Implementação ainda não alterada.
Task 4: RED confirmado pelo responsável — API 6 falhas/1 passe (7), browser 2 falhas/3 passes (5); módulo/chave inexistentes, timeout sem reconciliação e CPF inválido aceito.
Task 4 (A4): complete (sem commit; executado pelo agente com shell restabelecido — `pnpm --filter @destak/api test -- checkout.idempotency.spec.ts` → 1 suite PASS, 7/7 testes PASS, 3.073s; `pnpm --filter @destak/web test -- src/routes/Checkout.test.tsx` → 1 suite PASS, 5/5 testes PASS. Nenhum comportamento residual encontrado; nenhuma alteração de implementação necessária).
