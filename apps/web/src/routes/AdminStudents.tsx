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
          consentWhatsapp: form.get("consentWhatsapp") === "on",
          address: String(form.get("address") ?? "").trim() || undefined,
          addressNumber: String(form.get("addressNumber") ?? "").trim() || undefined,
          province: String(form.get("province") ?? "").trim() || undefined,
          postalCode: String(form.get("postalCode") ?? "").replace(/\D/g, "") || undefined,
          city: String(form.get("city") ?? "").trim() || undefined,
          state: String(form.get("state") ?? "").trim().toUpperCase() || undefined,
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
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void load(search);
            }}
            placeholder="Buscar por nome, e-mail ou CPF"
            aria-label="Buscar aluno"
            className="min-w-[240px] flex-1 rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
          />
          <button
            type="button"
            onClick={() => void load(search)}
            className="rounded-[4px] border border-stone px-4 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
          >
            Buscar
          </button>
          <label className="ml-auto flex cursor-pointer items-center gap-2 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood">
            <input
              type="checkbox"
              checked={showRemoved}
              onChange={(event) => setShowRemoved(event.target.checked)}
              className="h-4 w-4 accent-[var(--color-ink)]"
            />
            Mostrar removidos
          </label>
        </div>

        {students === null ? (
          <p className="text-sm text-driftwood">Carregando alunos…</p>
        ) : students.length === 0 ? (
          <p className="text-sm text-driftwood">Nenhum aluno cadastrado ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  {["Aluno", "CPF", "Situação", "Matrícula", "Ação"].map((header) => (
                    <th
                      key={header}
                      className="border-b border-stone px-3 py-2 text-left font-mono text-[11px] uppercase tracking-[0.004em] text-ash"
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
                    <td className="border-b border-stone px-3 py-3">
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
                      <span className="block text-[11px] text-mist">{student.email}</span>
                    </td>
                    <td className="border-b border-stone px-3 py-3 text-driftwood">
                      {student.cpf}
                    </td>
                    <td className="border-b border-stone px-3 py-3">
                      {removed ? (
                        <span className="inline-flex items-center rounded-[4px] bg-crimson px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.004em] text-parchment">
                          removido {new Date(student.deletedAt as string).toLocaleDateString("pt-BR")}
                        </span>
                      ) : (
                        statusLabel[student.status] ?? student.status
                      )}
                    </td>
                    <td className="border-b border-stone px-3 py-3 text-driftwood">
                      {student.enrollment
                        ? `${student.enrollment.plan.category} · ${student.enrollment.contractedLessons} aulas`
                        : "sem matrícula"}
                    </td>
                    <td className="border-b border-stone px-3 py-3">
                      {!removed ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void generateLink(student.userId)}
                          className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink disabled:opacity-50"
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

      <section className="flex flex-col gap-4 border-t border-stone pt-8">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Inserir aluno manualmente</h2>
        <p className="max-w-[70ch] text-[12px] text-driftwood">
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
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Nome completo</span>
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
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">CPF (11 dígitos)</span>
            <input
              name="cpf"
              required
              inputMode="numeric"
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Telefone com DDD
            </span>
            <input
              name="phone"
              required
              inputMode="tel"
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Plano (opcional)
            </span>
            <select
              name="planId"
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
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
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Aulas contratadas
            </span>
            <input
              name="contractedLessons"
              type="number"
              min={0}
              max={200}
              defaultValue={20}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <label className="flex items-start gap-2.5 rounded-[4px] border border-stone bg-bone p-3 text-[12px] leading-relaxed text-driftwood">
              <input
                type="checkbox"
                name="consentWhatsapp"
                className="mt-0.5 h-4 w-4 flex-none accent-[var(--color-ink)]"
              />
              <span>
                Aluno consente em receber avisos da autoescola por <strong>WhatsApp</strong> (LGPD
                art. 8º — a data do aceite é registrada).
              </span>
            </label>
          </div>

          <fieldset className="flex flex-col gap-3 sm:col-span-2">
            <legend className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Endereço (opcional — usado no aviso de pagamento)
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Rua</span>
                <input name="address" maxLength={120} className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Número</span>
                <input name="addressNumber" maxLength={20} className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Bairro</span>
                <input name="province" maxLength={60} className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">CEP</span>
                <input name="postalCode" inputMode="numeric" maxLength={8} placeholder="22010000" className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Cidade</span>
                <input name="city" maxLength={60} className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">UF</span>
                <input name="state" maxLength={2} placeholder="RJ" className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20" />
              </label>
            </div>
          </fieldset>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {busy ? "Salvando…" : "Inserir aluno"}
            </button>
          </div>
        </form>
      </section>
    </AreaShell>
  );
}
