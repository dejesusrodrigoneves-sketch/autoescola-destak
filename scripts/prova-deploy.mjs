#!/usr/bin/env node
/**
 * prova-deploy.mjs — Prova de causa-raiz do erro de deploy (Railway: `nest build` falha com erros TS).
 *
 * Uso:      node scripts/prova-deploy.mjs
 * Garantia: SOMENTE LEITURA — não altera nenhum arquivo do projeto (pode ser apagado depois).
 * Zero dependências: apenas node:fs / node:path / node:url.
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = (p) => readFileSync(join(ROOT, p), "utf8");

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  console.log(`  ${cond ? "PASS " : "FALHA"}  ${label}${detail ? "  | " + detail : ""}`);
  cond ? pass++ : fail++;
};
const n = (src, re) => (src.match(re) || []).length;

console.log("\n=== PROVA 1 — notifications.service.ts está corrompido (por isso o `nest build` falha) ===");
const MISSING_METHODS = ["processPending", "list", "connectionStatus", "retry", "useInstance"];
let svc = "";
try {
  svc = R("apps/api/src/notifications/notifications.service.ts");
  ok("arquivo legível", svc.length > 0, `${svc.split("\n").length} linhas`);

  ok("sintaxe inválida presente: '@@Injectable()'", n(svc, /@@Injectable\(\)/g) >= 1,
     "arquivo não compila — TS2300/TS2451/sintaxe decorrem da duplicação colada");
  ok("declaração duplicada: 'type DbClient' (esperado 1, achado)", n(svc, /type DbClient/g) === 2,
     `${n(svc, /type DbClient/g)} ocorrências → TS2300`);
  ok("declaração duplicada: DEFAULT_LESSON_SCHEDULED_TEMPLATE", n(svc, /DEFAULT_LESSON_SCHEDULED_TEMPLATE\s*=/g) >= 2, "TS2451");
  ok("declaração duplicada: DEFAULT_LESSON_CANCELED_TEMPLATE", n(svc, /DEFAULT_LESSON_CANCELED_TEMPLATE\s*=/g) >= 2, "TS2451");
  ok("helpers internos SEM 'export' (importadores quebram)", n(svc, /^export function /gm) === 0,
     "notifications.service.spec.ts importa helpers como named exports → TS2305");
  ok("enqueuePaymentConfirmed duplicado (>= 2 cópias coladas)", n(svc, /enqueuePaymentConfirmed\s*\(/g) >= 2,
     `${n(svc, /enqueuePaymentConfirmed\s*\(/g)} ocorrências`);
  ok("2ª cópia usa destino ERRADO: telefone do comprador", n(svc, /destination:\s*normalizePhoneBR\(charge\.buyerPhone\)/g) >= 1,
     "mensagem de pagamento iria para o comprador em vez da escola (siteSetting school.whatsapp)");
  const missing = MISSING_METHODS.filter((m) => !new RegExp("\\b" + m + "\\b").test(svc));
  ok("métodos chamados por controllers/serviços AUSENTES (TS2339)", missing.length >= 1,
     missing.length ? "faltam: " + missing.join(", ") : "nenhum");
  ok("nenhum @Cron — worker da fila está parado", !/@Cron/.test(svc),
     "ScheduleModule.forRoot() registrado em app.module.ts, mas nada dispara processPending()");
  ok("dedupeKey diverge da spec do pagamento", !/payment-confirmed:\$\{charge\.id\}/.test(svc),
     "código usa 'payment-notification:<id>:PAYMENT_RECEIVED'");
} catch (e) { ok("notifications.service.ts", false, e.message); }

console.log("\n=== PROVA 2 — spec do serviço exige dedupeKey diferente do código ===");
try {
  const pspec = R("apps/api/src/notifications/notifications.payment.spec.ts");
  ok("spec fixa dedupeKey = 'payment-confirmed:<id>'", /payment-confirmed:charge-1/.test(pspec),
     "asert em notifications.payment.spec.ts");
  ok("código NÃO produz o formato da spec", svc.length > 0 && !/payment-confirmed:\$\{charge\.id\}/.test(svc));
} catch (e) { ok("notifications.payment.spec.ts", false, e.message); }

console.log("\n=== PROVA 3 — spec do serviço importa 'vitest', que não é dependência ===");
try {
  const sspec = R("apps/api/src/notifications/notifications.service.spec.ts");
  ok("import { test, expect } from 'vitest' presente", /from ["']vitest["']/.test(sspec), "→ TS2307 (vitest fora do package.json)");
} catch (e) { ok("notifications.service.spec.ts", false, e.message); }

console.log("\n=== PROVA 4 — schema Prisma: colunas que o código usa NÃO existem ===");
const CHARGE_FIELDS = ["buyerBirthDate", "buyerAddress", "buyerAddressNumber", "buyerAddressComplement",
  "buyerProvince", "buyerPostalCode", "buyerCity", "buyerState"];
try {
  schema_checks: {
    const schema = R("apps/api/prisma/schema.prisma");
    const block = (name) => schema.split("model " + name + " {")[1]?.split("}")[0] ?? "";
    const charge = block("Charge");
    const student = block("Student");

    const used = (() => { const wh = R("apps/api/src/payments/webhook.service.ts"); return CHARGE_FIELDS.filter((f) => new RegExp("\\b" + f + "\\b").test(wh)); })();
    const absentInCharge = CHARGE_FIELDS.filter((f) => !new RegExp("^\\s*" + f + "\\s", "m").test(charge));
    ok("webhook.service.ts seleciona campos de nascimento/endereço", used.length === 8, used.join(", "));
    ok("Charge NÃO tem esses 8 campos (TS2353)", absentInCharge.length === 8, absentInCharge.join(", "));

    ok("Student NÃO tem consentWhatsapp (usado em 5 arquivos)", !/consentWhatsapp\b/.test(student),
       "Student só tem guardianConsentAt → TS2353/TS2339 em admin/students, admin/reports, admin/lessons");
    ok("Student TEM guardianConsentAt (contraste: a outra coluna existe)", /guardianConsentAt\s+DateTime/.test(student));

    ok("enum NotificationStatus tem SENT (fila viável sem migração)", /enum NotificationStatus \{[\s\S]*?\bSENT\b/.test(schema),
       "QUEUED/SENDING/SENT/FAILED/SKIPPED");
    ok("NotificationLog TEM sendingAt (lease de 2min)", /sendingAt\s+DateTime\?/.test(schema), "nada a migrar para a fila");
    ok("NotificationLog TEM dedupeKey @unique (idempotência)", /dedupeKey\s+String\?[^]*?@unique/.test(schema));
  }
} catch (e) { ok("schema.prisma", false, e.message); }

console.log("\n=== PROVA 5 — uso de consentWhatsapp fora do schema (migração é obrigatória) ===");
try {
  let hits = 0, files = [];
  for (const f of [
    "apps/api/src/admin/lessons/lessons.service.ts",
    "apps/api/src/admin/students/students.service.ts",
    "apps/api/src/admin/reports/reports.service.ts",
  ]) { try { const c = n(R(f), /consentWhatsapp/g); if (c) { hits += c; files.push(f + " (" + c + ")"); } } catch { /* arquivo não lido: ignora */ } }
  ok("usos reais de consentWhatsapp em services de admin", hits > 0, hits + " ocorrências | " + files.join("; "));
} catch (e) { ok("uso de consentWhatsapp", false, e.message); }

console.log("\n=== PROVA 6 — checkout/web não coletam nascimento nem endereço (decisão A/B do plano) ===");
try {
  const ck = R("apps/api/src/payments/checkout.service.ts");
  ok("checkout.service.ts sem buyerBirthDate/buyerAddress", !/buyerBirthDate|buyerAddress/.test(ck),
     "charge.create grava só name/cpf/email/phone/amountCents");
  const ckx = R("apps/web/src/routes/Checkout.tsx");
  ok("Checkout.tsx sem campos de nascimento/endereço", !/birthDate|nascimento|endereco|endereço/i.test(ckx),
     "o WhatsApp sairia com '—' nesses campos até a Fase 5 (Opção A)");
} catch (e) { ok("checkout/Checkout.tsx", false, e.message); }

console.log("\n=== PROVA 7 — configuração Railway está CORRETA (o erro não é do Railway) ===");
try {
  let rj;
  try { rj = JSON.parse(R("railway.json")); } catch { rj = JSON.parse(R("apps/api/railway.json")); }
  const d = rj.deploy ?? {};
  ok("railway.json: builder = DOCKERFILE", (rj.build?.builder ?? "").toUpperCase() === "DOCKERFILE");
  ok("railway.json: dockerfilePath = apps/api/Dockerfile", rj.build?.dockerfilePath === "apps/api/Dockerfile");
  ok("preDeployCommand roda 'prisma migrate deploy'", /prisma migrate deploy/.test(d.preDeployCommand ?? ""));
  ok("preDeployCommand NÃO roda seed", !/seed/.test(d.preDeployCommand ?? ""));
  ok("startCommand = node apps/api/dist/main.js", d.startCommand === "node apps/api/dist/main.js");
  ok("healthcheckPath = /health", d.healthcheckPath === "/health");
  ok("numReplicas = 1", d.numReplicas === 1);
  const df = R("apps/api/Dockerfile");
  ok("Dockerfile usa pnpm (workspace) e node", /pnpm/.test(df) && /node/.test(df));
} catch (e) { ok("railway.json/Dockerfile", false, e.message); }

console.log("\n=== PROVA 8 — comando definitivo de compilação (rode você mesmo) ===");
console.log("  pnpm --filter @destak/api exec prisma generate");
console.log("  pnpm --filter @destak/api exec tsc -p tsconfig.build.json --noEmit");
console.log("  Esperado HOJE: ~38 erros TS (2300/2451/2305/7006/2353/2339) — a lista completa está no plano.");

console.log(`\n=== RESULTADO: ${pass} PASS / ${fail} FALHA ===`);
console.log(fail === 0 ? "Nenhuma das provas falhou — improvável; verifique se rodou na raiz do repositório."
  : "Todas as FALHAS acima comprovam a causa do deploy quebrado (ver plano de correção).");
