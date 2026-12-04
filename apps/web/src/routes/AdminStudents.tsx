import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Student = {
  id: string;
  userId: string;
  name: string;
  email: string;
  cpf: string;
  phone: string;
  status: string;
  deletedAt?: string | null;
  enrollment: {
    id: string;
    contractedLessons: number;
    plan: { name: string; category: string };
  } | null;
};

type Plan = { id: string; name: string; category: string; active: boolean };

type AccessLink = { url: string; expiresAt: string };

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

const statusLabel: Record<string, string> = {
  ACTIVE: "ativo",
  PENDING: "aguardando acesso",
  BLOCKED: "bloqueado",
  INACTIVE: "inativo",
};

export function AdminStudents() {
  const [students, setStudents] = useState<Student[] | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [search, setSearch] = useState("");
  const [showRemoved, setShowRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<AccessLink | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (term: string) => {
    try {
      const params = new URLSearchParams();
      if (term.trim()) params.set("q", term.trim());
      if (showRemoved) params.set("includeRemoved", "true");
      const query = params.toString() ? `?${params.toString()}` : "";
      const data = await apiFetch<Student[]>(`/admin/students${query}`);
      setStudents(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [showRemoved]);

  useEffect(() => {
    void load("");
  }, [load]);

  useEffect(() => {
    void load(search);
  }, [load, search]);

  useEffect(() => {
    void apiFetch<Plan[]>("/admin/plans")
      .then((data) => setPlans(data.filter((plan) => plan.active)))
      .catch(() => setPlans([]));
  }, []);

  async function createStudent(form: FormData) {
    setBusy(true);
    setError(null);
    setLink(null);

    const planId = String(form.get("planId") ?? "");
    const lessons = Number(form.get("contractedLessons") ?? 0);

    try {
      await apiFetch("/admin/students", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") ?? "").trim(),
          email: String(form.get("email") ?? "").trim(),
          cpf: String(form.get("cpf") ?? "").replace(/\D/g, ""),
          phone: String(form.get("phone") ?? "").replace(/\D/g, ""),
          ...(planId ? { planId, contractedLessons: lessons } : {}),
        }),
      });

      await load(search);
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
      await load(search);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Alunos e matrículas"
      subtitle="Cadastre o aluno, vincule o plano e gere o link de primeiro acesso. Sem senha provisória por e-mail — o link vale 24 h e é exibido uma única vez."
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
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void load(search);
            }}
            placeholder="Buscar por nome, e-mail ou CPF"
            aria-label="Buscar aluno"
            className="min-w-[240px] flex-1 rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
          />
          <button
            type="button"
            onClick={() => void load(search)}
            className="rounded-full border border-gold px-4 py-2 text-[11px] uppercase tracking-[0.1em] hover:bg-gold/10"
          >
            Buscar
          </button>
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-[11px] uppercase tracking-[0.1em] opacity-80">
            <input
              type="checkbox"
              checked={showRemoved}
              onChange={(event) => setShowRemoved(event.target.checked)}
              className="h-4 w-4 accent-[var(--color-gold)]"
            />
            Mostrar removidos
          </label>
        </div>

        {students === null ? (
          <p className="text-sm opacity-70">Carregando alunos…</p>
        ) : students.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum aluno cadastrado ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  {["Aluno", "CPF", "Situação", "Matrícula", "Ação"].map((header) => (
                    <th
                      key={header}
                      className="border-b border-dotted border-gold/30 px-3 py-2 text-left text-[10px] uppercase tracking-[0.12em] opacity-65"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map((student) => {
                  const removed = Boolean(student.deletedAt);

                  return (
                  <tr key={student.id} className={removed ? "opacity-45" : ""}>
                    <td className="border-b border-dotted border-gold/15 px-3 py-3">
                      {removed ? (
                        <span className="line-through">{student.name}</span>
                      ) : (
                        <a
                          href={`/admin/alunos/${student.id}`}
                          className="underline-offset-4 hover:underline"
                        >
                          {student.name}
                        </a>
                      )}
                      <span className="block text-[11px] opacity-60">{student.email}</span>
                    </td>
                    <td className="border-b border-dotted border-gold/15 px-3 py-3 opacity-80">
                      {student.cpf}
                    </td>
                    <td className="border-b border-dotted border-gold/15 px-3 py-3">
                      {removed ? (
                        <span className="rounded-full bg-chili px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-white">
                          removido {new Date(student.deletedAt as string).toLocaleDateString("pt-BR")}
                        </span>
                      ) : (
                        statusLabel[student.status] ?? student.status
                      )}
                    </td>
                    <td className="border-b border-dotted border-gold/15 px-3 py-3 opacity-80">
                      {student.enrollment
                        ? `${student.enrollment.plan.category} · ${student.enrollment.contractedLessons} aulas`
                        : "sem matrícula"}
                    </td>
                    <td className="border-b border-dotted border-gold/15 px-3 py-3">
                      {!removed ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void generateLink(student.userId)}
                          className="rounded-full border border-gold px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
                        >
                          Gerar acesso
                        </button>
                      ) : null}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4 border-t border-dotted border-gold/40 pt-8">
        <h2 className="font-display text-2xl uppercase">Inserir aluno manualmente</h2>
        <p className="max-w-[70ch] text-[12px] opacity-70">
          Para matrícula feita no balcão, sem passar pelo site. O aluno recebe o link de primeiro
          acesso depois.
        </p>

        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void createStudent(new FormData(form));
            form.reset();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Nome completo</span>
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
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">CPF (11 dígitos)</span>
            <input
              name="cpf"
              required
              inputMode="numeric"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Telefone com DDD
            </span>
            <input
              name="phone"
              required
              inputMode="tel"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Plano (opcional)
            </span>
            <select
              name="planId"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            >
              <option value="">Sem matrícula agora</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} · {plan.category}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Aulas contratadas
            </span>
            <input
              name="contractedLessons"
              type="number"
              min={0}
              max={200}
              defaultValue={20}
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
            >
              {busy ? "Salvando…" : "Inserir aluno"}
            </button>
          </div>
        </form>
      </section>
    </AreaShell>
  );
}
