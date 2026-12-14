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
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      {link ? (
        <div className="flex flex-col gap-2 rounded-[4px] border border-crimson/40 bg-crimson/10 p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-crimson">
            Link de primeiro acesso — copie agora
          </p>
          <code className="break-all text-sm">{link.url}</code>
          <p className="text-[11px] text-driftwood">
            Expira em {new Date(link.expiresAt).toLocaleString("pt-BR")}
          </p>
          <button
            type="button"
            onClick={() => setLink(null)}
            className="mt-1 w-fit rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
          >
            Fechar
          </button>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Cadastrados</h2>

        {instructors === null ? (
          <p className="text-sm text-driftwood">Carregando instrutores…</p>
        ) : instructors.length === 0 ? (
          <p className="text-sm text-driftwood">Nenhum instrutor cadastrado ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {instructors.map((instructor) => (
              <article
                key={instructor.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-stone bg-bone p-4 text-sm"
              >
                <div>
                  <p className="font-display text-sm font-medium tracking-[-0.01em]">{instructor.name}</p>
                  <p className="mt-1 text-[12px] text-mist">{instructor.user.email}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
                    {statusLabel[instructor.user.status] ?? instructor.user.status}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void generateLink(instructor.userId)}
                    className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink disabled:opacity-50"
                  >
                    Gerar acesso
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4 border-t border-stone pt-8">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Novo instrutor</h2>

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
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Nome</span>
            <input
              name="name"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">E-mail</span>
            <input
              name="email"
              type="email"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Telefone (opcional)
            </span>
            <input
              name="phone"
              inputMode="tel"
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={busy}
              className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {busy ? "Salvando…" : "Cadastrar instrutor"}
            </button>
          </div>
        </form>
      </section>
    </AreaShell>
  );
}
