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
      <label htmlFor={id} className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-75">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-full border border-cardamom bg-transparent py-3 pl-5 pr-14 text-sm text-gold outline-none focus:border-gold focus:outline-2 focus:outline-gold/30 focus:outline-offset-1"
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="absolute right-1 grid h-11 w-11 place-items-center rounded-full text-gold opacity-80 hover:bg-gold/10 hover:opacity-100"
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
        className="flex w-full max-w-[440px] flex-col gap-5 rounded-[6px] border border-cardamom bg-clove p-8"
        noValidate
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <h1 className="font-display text-3xl uppercase leading-none">
            {forced ? "Defina sua nova senha" : "Trocar senha"}
          </h1>
          {forced ? (
            <p className="text-xs opacity-70">
              Sua conta foi criada com uma senha provisória. Você precisa trocar agora para
              continuar.
            </p>
          ) : (
            <p className="text-xs opacity-70">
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

        <p className="text-[11px] leading-relaxed opacity-65">
          Mínimo de 8 caracteres, com pelo menos uma letra e um número.
        </p>

        {error ? (
          <p role="alert" className="text-xs text-[#ff9db8]">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gold px-5 py-3.5 font-display text-sm uppercase tracking-[0.06em] text-clove hover:bg-gold/90 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting ? "Salvando…" : "Salvar nova senha"}
        </button>
      </form>
    </section>
  );
}
