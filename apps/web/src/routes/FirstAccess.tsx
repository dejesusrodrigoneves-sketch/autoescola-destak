import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, apiFetch } from "@/lib/api";

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      {open ? <path d="M3 3l18 18" /> : null}
    </svg>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash"
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-[4px] border border-stone bg-parchment py-3 pl-4 pr-12 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="absolute right-1 grid h-10 w-10 place-items-center rounded-[4px] text-ash transition-colors hover:bg-linen hover:text-ink"
        >
          <EyeIcon open={visible} />
        </button>
      </div>
    </div>
  );
}

function validate(password: string, confirmation: string): string | null {
  if (password.length < 8) return "A senha precisa ter pelo menos 8 caracteres";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "A senha precisa ter pelo menos uma letra e um número";
  }
  if (password !== confirmation) return "As duas senhas não são iguais";
  return null;
}

export function FirstAccess() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setError(null);

    const problem = validate(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }

    setSubmitting(true);

    try {
      await apiFetch<void>("/auth/first-access", {
        method: "POST",
        body: JSON.stringify({ token, password }),
        noRetry: true,
      });

      navigate("/entrar?definida=1", { replace: true });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 410) {
        setExpired(true);
        setError(cause.message);
      } else if (cause instanceof ApiError) {
        setError(cause.message);
      } else {
        setError("Não foi possível definir a senha agora. Tente de novo.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="flex min-h-[70vh] items-center justify-center px-5 py-16">
      <div className="flex w-full max-w-[440px] flex-col gap-5 rounded-[4px] border border-stone bg-bone p-8 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
        <div className="flex flex-col items-center gap-3 text-center">
          <h1 className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] text-ink">Definir senha</h1>
          <p className="text-xs text-driftwood">
            Este link vale por 24 horas e só pode ser usado uma vez.
          </p>
        </div>

        {!token ? (
          <p role="alert" className="text-sm text-crimson">
            Link inválido: falta o código de acesso. Peça um novo à autoescola.
          </p>
        ) : expired ? (
          <div className="flex flex-col gap-3">
            <p role="alert" className="text-sm text-crimson">
              Este link expirou ou já foi usado. Peça um novo link à autoescola.
            </p>
            <a
              href="/entrar"
              className="w-fit rounded-[4px] border border-stone px-4 py-2 text-[13px] font-medium text-driftwood transition-colors hover:border-ash hover:text-ink"
            >
              Ir para o login
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
            <PasswordField
              id="senha"
              label="Senha"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
            />
            <PasswordField
              id="confirmacao"
              label="Confirmar senha"
              value={confirmation}
              onChange={setConfirmation}
              autoComplete="new-password"
            />

            <p className="text-[11px] leading-relaxed text-mist">
              Mínimo de 8 caracteres, com pelo menos uma letra e um número.
            </p>

            {error ? (
              <p role="alert" className="text-xs text-crimson">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[4px] border border-ink bg-ink px-5 py-3 text-sm font-medium text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Salvando…" : "Salvar senha"}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
