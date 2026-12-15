import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatCentsToBRL } from "@destak/shared";
import { ApiError, apiFetch } from "@/lib/api";

type Plan = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  priceCents: number;
  maxInstallments: number;
  includes: string[];
};

type CheckoutResult = {
  publicToken: string;
  /** Presente quando method = CREDIT_CARD: fatura hospedada do Asaas. */
  redirectUrl: string | null;
};

type Method = "PIX" | "BOLETO" | "CREDIT_CARD";

const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

const methodLabel: Record<Method, { title: string; hint: string }> = {
  PIX: { title: "Pix", hint: "aprova na hora" },
  BOLETO: { title: "Boleto", hint: "vence em 3 dias" },
  CREDIT_CARD: { title: "Cartão", hint: "você paga na página segura do Asaas" },
};

/**
 * Mensagem ao pagador por categoria: validações acionáveis (400/409/422) e o
 * 503 padronizado mostram a mensagem do nosso backend; qualquer outro 5xx,
 * erro de rede ou exceção desconhecida mostra texto genérico — nunca vaza
 * detalhes do gateway.
 */
export function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 400 || cause.status === 409 || cause.status === 422 || cause.status === 503) {
      return cause.message;
    }
  }
  return "Não foi possível criar a cobrança. Tente de novo.";
}

function fieldClass(): string {
  return "w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20";
}

/** Reutiliza a chave apenas para retry identico; qualquer mudanca gera outro UUID. */
export function checkoutRequestKey(
  payload: string,
  previous?: { payload: string; key: string },
): string {
  if (previous?.payload === payload) return previous.key;
  return globalThis.crypto.randomUUID();
}

export function Checkout() {
  const { planId } = useParams<{ planId: string }>();
  const navigate = useNavigate();

  const [plan, setPlan] = useState<Plan | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [method, setMethod] = useState<Method>("PIX");
  const [installments, setInstallments] = useState(1);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentWhatsapp, setConsentWhatsapp] = useState(false);
  const requestRef = useRef<{ payload: string; key: string } | undefined>(undefined);

  useEffect(() => {
    void apiFetch<Plan[]>("/public/plans")
      .then((plans) => {
        const found = plans.find((item) => item.id === planId) ?? null;
        setPlan(found);
        if (!found) setLoadError("Plano não encontrado ou indisponível.");
      })
      .catch(() => setLoadError("Não foi possível carregar o plano."));
  }, [planId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan || submitting) return;

    setError(null);
    setSubmitting(true);

    const form = new FormData(event.currentTarget);

    try {
      // Campos opcionais so vao no payload quando preenchidos, para o servidor
      // distinguir "ausente" de "vazio".
      const optional = (name: string, transform?: (value: string) => string) => {
        const raw = String(form.get(name) ?? "").trim();
        return raw ? (transform ? transform(raw) : raw) : undefined;
      };
      const birthDate = optional("birthDate");
      const address = optional("address");
      const addressNumber = optional("addressNumber");
      const complement = optional("complement");
      const province = optional("province");
      const postalCode = optional("postalCode", (value) => value.replace(/\D/g, ""));
      const city = optional("city");
      const state = optional("state", (value) => value.toUpperCase());

      const payload = {
        planId: plan.id,
        name: String(form.get("name") ?? "").trim(),
        cpf: String(form.get("cpf") ?? "").replace(/\D/g, ""),
        phone: String(form.get("phone") ?? "").replace(/\D/g, ""),
        ...(String(form.get("email") ?? "").trim()
          ? { email: String(form.get("email") ?? "").trim().toLowerCase() }
          : {}),
        ...(birthDate ? { birthDate } : {}),
        ...(address ? { address } : {}),
        ...(addressNumber ? { addressNumber } : {}),
        ...(complement ? { complement } : {}),
        ...(province ? { province } : {}),
        ...(postalCode ? { postalCode } : {}),
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        method,
        ...(method === "CREDIT_CARD" ? { installments } : {}),
        consentTerms: consentAccepted,
        consentWhatsapp,
      };
      const serialized = JSON.stringify(payload);
      const idempotencyKey = checkoutRequestKey(serialized, requestRef.current);
      requestRef.current = { payload: serialized, key: idempotencyKey };

      const result = await apiFetch<CheckoutResult>("/public/checkout", {
        method: "POST",
        body: JSON.stringify({ ...payload, idempotencyKey }),
      });

      requestRef.current = undefined;

      // Cartao: a fatura hospedada do Asaas recebe o cartao; nos voltamos pelo
      // webhook. Os outros meios ficam na nossa propria pagina de status.
      if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
        return;
      }

      navigate(`/pagamento/${result.publicToken}`, { replace: true });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-[980px] flex-col gap-8 px-5 py-16">
      <header className="flex flex-col gap-2">
        <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">Checkout</p>
        <h1 className="font-display text-[clamp(28px,5vw,44px)] leading-[1.1] tracking-[-0.03em] text-ink">
          Fechar matrícula
        </h1>
      </header>

      {loadError ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {loadError}
        </p>
      ) : plan === null ? (
        <p className="text-sm text-driftwood">Carregando plano…</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <label className="flex flex-col gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                Nome completo
              </span>
              <input name="name" required minLength={3} maxLength={80} className={fieldClass()} />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                  CPF (só números)
                </span>
                <input
                  name="cpf"
                  required
                  inputMode="numeric"
                  pattern="\d{11}"
                  title="11 dígitos"
                  className={fieldClass()}
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                  WhatsApp com DDD
                </span>
                <input
                  name="phone"
                  required
                  inputMode="tel"
                  pattern="\d{10,11}"
                  title="DDD + número"
                  className={fieldClass()}
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                E-mail (opcional)
              </span>
              <input name="email" type="email" className={fieldClass()} />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                  Data de nascimento
                </span>
                <input name="birthDate" type="date" required className={fieldClass()} />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                  CEP
                </span>
                <input
                  name="postalCode"
                  required
                  inputMode="numeric"
                  pattern="\d{5}-?\d{3}"
                  title="CEP com 8 dígitos"
                  placeholder="22000-000"
                  className={fieldClass()}
                />
              </label>
            </div>

            <fieldset className="flex flex-col gap-3">
              <legend className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                Endereço (para o contato da autoescola)
              </legend>

              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                    Rua / logradouro
                  </span>
                  <input name="address" required maxLength={120} className={fieldClass()} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                    Número
                  </span>
                  <input name="addressNumber" required maxLength={20} className={fieldClass()} />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                    Complemento (opcional)
                  </span>
                  <input name="complement" maxLength={60} className={fieldClass()} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                    Bairro
                  </span>
                  <input name="province" required maxLength={60} className={fieldClass()} />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                    Cidade
                  </span>
                  <input name="city" required maxLength={60} className={fieldClass()} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">UF</span>
                  <select name="state" required defaultValue="RJ" className={fieldClass()}>
                    {UFS.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                Forma de pagamento
              </legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {(Object.keys(methodLabel) as Method[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={method === option}
                    onClick={() => {
                      setMethod(option);
                      setInstallments(1);
                    }}
                    className={
                      method === option
                        ? "rounded-[4px] border border-ink bg-linen px-4 py-3 text-left"
                        : "rounded-[4px] border border-stone px-4 py-3 text-left transition-colors hover:bg-linen/60"
                    }
                  >
                    <span className="block font-display text-sm font-medium tracking-[-0.01em] text-ink">
                      {methodLabel[option].title}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-mist">
                      {methodLabel[option].hint}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            {method === "CREDIT_CARD" && plan.maxInstallments > 1 ? (
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                  Parcelas
                </span>
                <select
                  value={installments}
                  onChange={(event) => setInstallments(Number(event.target.value))}
                  className={fieldClass()}
                >
                  {Array.from({ length: plan.maxInstallments }, (_, index) => index + 1).map(
                    (option) => (
                      <option key={option} value={option}>
                        {option}x de {formatCentsToBRL(Math.round(plan.priceCents / option))}
                        {option === 1 ? " (à vista)" : ""}
                      </option>
                    ),
                  )}
                </select>
                <span className="text-[11px] text-mist">
                  Total no cartão: {formatCentsToBRL(plan.priceCents)} · sem acréscimo para você
                </span>
              </label>
            ) : null}

            {method === "CREDIT_CARD" ? (
              <p className="rounded-[4px] border border-stone bg-linen p-4 text-[12px] leading-relaxed text-driftwood">
                Ao continuar, você é levado para a <strong>página segura do Asaas</strong>, onde
                digita os dados do cartão. Eles não passam pelo site da autoescola. Depois do
                pagamento, você volta automaticamente para cá.
              </p>
            ) : null}

            <label className="flex items-start gap-2.5 rounded-[4px] border border-stone bg-bone p-4 text-[12px] leading-relaxed text-driftwood">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(event) => setConsentAccepted(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-none accent-[var(--color-ink)]"
              />
              <span>
                Li e aceito os{" "}
                <a href="/termos" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  termos de uso
                </a>{" "}
                e a{" "}
                <a href="/privacidade" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  política de privacidade
                </a>
                . Sem isso, a matrícula não pode ser criada.
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-[4px] border border-stone bg-bone p-4 text-[12px] leading-relaxed text-driftwood">
              <input
                type="checkbox"
                checked={consentWhatsapp}
                onChange={(event) => setConsentWhatsapp(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-none accent-[var(--color-ink)]"
              />
              <span>
                Aceito receber a confirmação do pagamento e os avisos da autoescola pelo{" "}
                <strong>WhatsApp</strong> informado acima. Sem isso, você não recebe o link de
                acesso à plataforma.
              </span>
            </label>

            {error ? (
              <p role="alert" className="text-xs text-crimson">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting || !consentAccepted || !consentWhatsapp}
              className="w-fit rounded-[4px] border border-ink bg-ink px-6 py-3 text-sm font-medium text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {submitting
                ? "Processando…"
                : method === "CREDIT_CARD"
                  ? "Ir para o pagamento com cartão"
                  : "Ir para o pagamento"}
            </button>

            <p className="text-[11px] leading-relaxed text-mist">
              O valor cobrado é o preço do plano. As taxas do meio de pagamento ficam por conta da
              autoescola.
            </p>
          </form>

          <aside className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-6 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
            <span className="inline-flex w-fit items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
              {plan.category}
            </span>
            <h2 className="font-display text-xl font-medium leading-snug tracking-[-0.01em] text-ink">{plan.name}</h2>
            <p className="font-display text-[32px] font-medium leading-none tracking-[-0.02em] text-ink">
              {formatCentsToBRL(plan.priceCents)}
            </p>
            <p className="text-[12px] text-mist">
              {plan.maxInstallments > 1
                ? `Cartão em até ${plan.maxInstallments}x`
                : "Pagamento à vista"}
            </p>

            {plan.description ? (
              <p className="text-sm leading-relaxed text-driftwood">{plan.description}</p>
            ) : null}

            {plan.includes.length > 0 ? (
              <ul className="flex flex-col gap-1.5 text-sm text-driftwood">
                {plan.includes.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span aria-hidden="true" className="text-forest">✓</span>
                    {item}
                  </li>
                ))}
              </ul>
            ) : null}
          </aside>
        </div>
      )}
    </section>
  );
}
