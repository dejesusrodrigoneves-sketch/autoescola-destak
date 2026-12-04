import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Instructor = {
  id: string;
  userId: string;
  name: string;
  phone: string | null;
  active: boolean;
  user: { email: string; status: string };
};

type AccessLink = { url: string; expiresAt: string };

const statusLabel: Record<string, string> = {
  ACTIVE: "ativo",
  PENDING: "aguardando acesso",
  BLOCKED: "bloqueado",
  INACTIVE: "inativo",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

export function AdminInstructors() {
  const [instructors, setInstructors] = useState<Instructor[] | null>(null);
  const [link, setLink] = useState<AccessLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Instructor[]>("/admin/instructors");
      setInstructors(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createInstructor(form: FormData) {
    setBusy(true);
    setError(null);
    setLink(null);

    try {
      await apiFetch("/admin/instructors", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") ?? "").trim(),
          email: String(form.get("email") ?? "").trim(),
          ...(String(form.get("phone") ?? "").trim()
            ? { phone: String(form.get("phone") ?? "").replace(/\D/g, "") }
            : {}),
        }),
      });

      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function generateLink(userId: string) {
    setBusy(true);
    setError(null);

    try {
      const data = await apiFetch<AccessLink>(`/admin/users/${userId}/password-link`, {
        method: "POST",
      });
      setLink(data);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Instrutores"
      subtitle="O instrutor entra com o próprio e-mail e vê apenas as aulas que ministra. O acesso nasce do mesmo link de primeiro acesso do aluno."
    >
      {error ? (
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      {link ? (
        <div className="flex flex-col gap-2 rounded-[6px] border border-gold/60 bg-spice p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] opacity-75">
            Link de primeiro acesso — copie agora
          </p>
          <code className="break-all text-sm">{link.url}</code>
          <p className="text-[11px] opacity-65">
            Expira em {new Date(link.expiresAt).toLocaleString("pt-BR")}
          </p>
          <button
            type="button"
            onClick={() => setLink(null)}
            className="mt-1 w-fit rounded-full border border-cardamom px-3 py-1.5 text-[11px] uppercase tracking-[0.1em] hover:bg-gold/10"
          >
            Fechar
          </button>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-2xl uppercase">Cadastrados</h2>

        {instructors === null ? (
          <p className="text-sm opacity-70">Carregando instrutores…</p>
        ) : instructors.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum instrutor cadastrado ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {instructors.map((instructor) => (
              <article
                key={instructor.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] bg-spice p-4 text-sm"
              >
                <div>
                  <p className="font-display text-base uppercase">{instructor.name}</p>
                  <p className="mt-1 text-[12px] opacity-70">{instructor.user.email}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-85">
                    {statusLabel[instructor.user.status] ?? instructor.user.status}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void generateLink(instructor.userId)}
                    className="rounded-full border border-gold px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
                  >
                    Gerar acesso
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4 border-t border-dotted border-gold/40 pt-8">
        <h2 className="font-display text-2xl uppercase">Novo instrutor</h2>

        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void createInstructor(new FormData(form));
            form.reset();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Nome</span>
            <input
              name="name"
              required
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">E-mail</span>
            <input
              name="email"
              type="email"
              required
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Telefone (opcional)
            </span>
            <input
              name="phone"
              inputMode="tel"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
            >
              {busy ? "Salvando…" : "Cadastrar instrutor"}
            </button>
          </div>
        </form>
      </section>
    </AreaShell>
  );
}
