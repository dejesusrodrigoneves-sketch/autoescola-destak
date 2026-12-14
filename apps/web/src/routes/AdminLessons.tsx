import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Lesson = {
  id: string;
  scheduledAt: string;
  durationMin: number;
  status: string;
  type: string;
  studentName: string;
  instructorName: string;
  enrollmentId: string;
  instructorId: string;
};

type StudentRow = {
  id: string;
  name: string;
  enrollment: { id: string; plan: { name: string } } | null;
};

type Instructor = { id: string; name: string; active: boolean };

const statusLabel: Record<string, string> = {
  SCHEDULED: "agendada",
  DONE: "realizada",
  ABSENT: "falta",
  CANCELED: "cancelada",
  RESCHEDULED: "remarcada",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminLessons() {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Lesson[]>("/admin/lessons");
      setLessons(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
    void apiFetch<StudentRow[]>("/admin/students")
      .then((data) => setStudents(data.filter((student) => student.enrollment)))
      .catch(() => setStudents([]));
    void apiFetch<Instructor[]>("/admin/instructors")
      .then((data) => setInstructors(data.filter((instructor) => instructor.active)))
      .catch(() => setInstructors([]));
  }, [load]);

  async function schedule(form: FormData) {
    setBusy(true);
    setError(null);

    try {
      await apiFetch("/admin/lessons", {
        method: "POST",
        body: JSON.stringify({
          enrollmentId: String(form.get("enrollmentId") ?? ""),
          instructorId: String(form.get("instructorId") ?? ""),
          scheduledAt: new Date(String(form.get("scheduledAt") ?? "")).toISOString(),
          durationMin: Number(form.get("durationMin") ?? 60),
        }),
      });

      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function mark(id: string, status: "DONE" | "ABSENT") {
    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/lessons/${id}/attendance`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    const reason = window.prompt("Motivo do cancelamento (3 a 200 caracteres):");
    if (!reason) return;

    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/lessons/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Aulas"
      subtitle="Agende, registre presença e cancele. Presença só é liberada depois do horário da aula."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-3 border-t border-stone pt-6">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Agendar aula</h2>

        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void schedule(new FormData(form));
            form.reset();
          }}
        >
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Aluno</span>
            <select
              name="enrollmentId"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            >
              <option value="">Selecione</option>
              {students.map((student) => (
                <option key={student.id} value={student.enrollment?.id ?? ""}>
                  {student.name} · {student.enrollment?.plan.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Instrutor</span>
            <select
              name="instructorId"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            >
              <option value="">Selecione</option>
              {instructors.map((instructor) => (
                <option key={instructor.id} value={instructor.id}>
                  {instructor.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Data e hora
            </span>
            <input
              name="scheduledAt"
              type="datetime-local"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Duração (min)
            </span>
            <input
              name="durationMin"
              type="number"
              min={30}
              max={240}
              step={15}
              defaultValue={60}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <div className="sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={busy}
              className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {busy ? "Agendando…" : "Agendar"}
            </button>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Agenda</h2>

        {lessons === null ? (
          <p className="text-sm text-driftwood">Carregando aulas…</p>
        ) : lessons.length === 0 ? (
          <p className="text-sm text-driftwood">Nenhuma aula agendada ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {lessons.map((lesson) => {
              const past = new Date(lesson.scheduledAt) <= new Date();

              return (
                <article
                  key={lesson.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-stone bg-bone p-4 text-sm"
                >
                  <div className="flex flex-col">
                    <span className="font-display text-base uppercase">{lesson.studentName}</span>
                    <span className="text-[12px] text-mist">
                      {formatWhen(lesson.scheduledAt)} · {lesson.durationMin} min ·{" "}
                      {lesson.instructorName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
                      {statusLabel[lesson.status] ?? lesson.status}
                    </span>

                    {lesson.status === "SCHEDULED" && past ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void mark(lesson.id, "DONE")}
                          className="rounded-[4px] border border-ink bg-ink px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-50"
                        >
                          Compareceu
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void mark(lesson.id, "ABSENT")}
                          className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink disabled:opacity-50"
                        >
                          Faltou
                        </button>
                      </>
                    ) : null}

                    {lesson.status === "SCHEDULED" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void cancel(lesson.id)}
                        className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </AreaShell>
  );
}
