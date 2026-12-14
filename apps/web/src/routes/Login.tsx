import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "@/lib/api";
import { homeForRole, useAuth } from "@/lib/auth";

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

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const next = new URLSearchParams(location.search).get("next");
  const justDefined = new URLSearchParams(location.search).get("definida") === "1";
  // Mensagem vinda da troca de senha (sessoes antigas revogadas no servidor).
  const changedMessage = (location.state as { message?: string } | null)?.message ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setError(null);

    if (!email.trim() || !password) {
      setError("Preencha usuário e senha");
      return;
    }

    setSubmitting(true);

    try {
      const user = await login(email.trim(), password);
      navigate(next ?? homeForRole(user.role), { replace: true });
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Não foi possível entrar agora. Tente de novo em instantes.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="flex min-h-[70vh] items-center justify-center px-5 py-16">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-[420px] flex-col gap-5 rounded-[4px] border border-stone bg-bone p-8 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]"
        noValidate
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            role="img"
            aria-label="Espaço para o logo da autoescola"
            className="grid h-[92px] w-[92px] place-items-center rounded-full border border-dashed border-stone p-2 text-center font-mono text-[9px] uppercase leading-tight tracking-[0.004em] text-mist"
          >
            logo da autoescola
          </div>
          <h1 className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] text-ink">Entrar</h1>
          <p className="text-xs text-driftwood">Área do aluno e da autoescola</p>
        </div>

        {justDefined ? (
          <p
            role="status"
            className="rounded-[4px] border border-forest/25 bg-forest/10 px-4 py-2 text-center text-xs text-forest"
          >
            Senha definida. Entre com seu e-mail e a senha que você acabou de criar.
          </p>
        ) : null}

        {changedMessage ? (
          <p
            role="status"
            className="rounded-[4px] border border-forest/25 bg-forest/10 px-4 py-2 text-center text-xs text-forest"
          >
            {changedMessage}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <label htmlFor="login-email" className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
            Usuário
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            placeholder="seu@email.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error ? "true" : "false"}
            className="w-full rounded-[4px] border border-stone bg-parchment px-4 py-3 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="login-password" className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
            Senha
          </label>
          <div className="relative flex items-center">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Sua senha"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={error ? "true" : "false"}
              className="w-full rounded-[4px] border border-stone bg-parchment py-3 pl-4 pr-12 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            <button
              type="button"
              onClick={() => setShowPassword((current) => !current)}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              aria-pressed={showPassword}
              className="absolute right-1 grid h-10 w-10 place-items-center rounded-[4px] text-ash transition-colors hover:bg-linen hover:text-ink"
            >
              <EyeIcon open={showPassword} />
            </button>
          </div>
        </div>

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
          {submitting ? (
            <>
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-parchment/35 border-t-parchment"
              />
              Entrando…
            </>
          ) : (
            "Entrar"
          )}
        </button>

        <hr className="border-0 border-t border-stone" />

        <div className="flex flex-col items-center gap-2 text-center">
          <p className="text-xs text-driftwood underline underline-offset-4">
            Esqueceu a senha? Fale com a autoescola
          </p>
          <p className="text-[11px] leading-relaxed text-mist">
            O acesso é liberado pela equipe da Destak depois da matrícula. A redefinição de senha
            também é feita por ela.
          </p>
        </div>
      </form>
    </section>
  );
}
