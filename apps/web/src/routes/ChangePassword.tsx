import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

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
      <label htmlFor={id} className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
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

/**
 * Troca de senha. Usada de duas formas:
 *  - forçada: quando a conta nasceu com senha provisoria (mustChangePassword),
 *    o resto do sistema fica bloqueado ate trocar;
 *  - voluntaria: o proprio usuario, logado, troca a senha (sem pedir a antiga).
 */
export function ChangePassword({ forced = false }: { forced?: boolean }) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setError(null);

    if (password.length < 8) {
      setError("A senha precisa ter pelo menos 8 caracteres");
      return;
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError("A senha precisa ter pelo menos uma letra e um número");
      return;
    }
    if (password !== confirmation) {
      setError("As duas senhas não são iguais");
      return;
    }

    setSubmitting(true);

    try {
      await apiFetch<void>("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ newPassword: password }),
      });

      // A troca revoga TODAS as sessoes no servidor: limpar o cliente e voltar
      // ao login, sem restaurar a sessao antiga.
      await logout();
      navigate("/entrar", {
        replace: true,
        state: { message: "Senha alterada com sucesso. Entre com a nova senha." },
      });
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Não foi possível trocar a senha agora. Tente de novo.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="flex min-h-[70vh] items-center justify-center px-5 py-16">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-[440px] flex-col gap-5 rounded-[4px] border border-stone bg-bone p-8 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]"
        noValidate
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <h1 className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] text-ink">
            {forced ? "Defina sua nova senha" : "Trocar senha"}
          </h1>
          {forced ? (
            <p className="text-xs text-driftwood">
              Sua conta foi criada com uma senha provisória. Você precisa trocar agora para
              continuar.
            </p>
          ) : (
            <p className="text-xs text-driftwood">
              Você está logado, então não pedimos a senha antiga.
            </p>
          )}
        </div>

        <PasswordField
          id="nova-senha"
          label="Nova senha"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
        />
        <PasswordField
          id="confirmar-senha"
          label="Confirmar nova senha"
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
          {submitting ? "Salvando…" : "Salvar nova senha"}
        </button>
      </form>
    </section>
  );
}
