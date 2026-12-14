import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Student = { id: string; name: string; category: string | null };

type Report = { studentId: string; performance: string | null; content: string; updatedAt: string };

type Lesson = {
  id: string;
  scheduledAt: string;
  startedAt: string | null;
  endedAt: string | null;
  autoClosed: boolean;
  durationMin: number;
  status: string;
  type: string;
  students: { id: string; name: string }[];
  reports: Report[];
};

type Notification = {
  lessonId: string;
  autoClosed: boolean;
  endedAt: string | null;
  studentNames: string[];
  minutes: number;
};

type Overlay =
  | { mode: "start"; lesson: Lesson }
  | { mode: "report"; lesson: Lesson }
  | null;

const statusLabel: Record<string, string> = {
  SCHEDULED: "agendada",
  IN_PROGRESS: "em andamento",
  DONE: "encerrada",
  ABSENT: "falta",
  CANCELED: "cancelada",
  RESCHEDULED: "remarcada",
};

const performanceLabel: Record<string, string> = {
  EVOLUINDO: "Evoluindo bem",
  ATENCAO: "Precisa de atenção",
  APTO: "Apto para o exame",
};

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(total / 3600)).padStart(2, "0");
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

export function InstructorArea() {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { performance: string; content: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [lessonsData, notificationsData] = await Promise.all([
        apiFetch<Lesson[]>("/instructor/lessons"),
        apiFetch<Notification[]>("/instructor/notifications"),
      ]);
      setLessons(lessonsData);
      setNotifications(notificationsData);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
    void apiFetch<Student[]>("/instructor/students")
      .then(setStudents)
      .catch(() => setStudents([]));
  }, [load]);

  // Relogio para o cronometro da aula em andamento.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const running = useMemo(
    () => (lessons ?? []).find((lesson) => lesson.status === "IN_PROGRESS") ?? null,
    [lessons],
  );

  async function startLesson(lesson: Lesson) {
    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/instructor/lessons/${lesson.id}/start`, {
        method: "POST",
        body: JSON.stringify({ studentIds: selected }),
      });
      setOverlay(null);
      setSelected([]);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function finishLesson(lesson: Lesson) {
    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/instructor/lessons/${lesson.id}/finish`, { method: "POST" });
      await load();
      openReport(lesson.id);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function openReport(lessonId: string) {
    const lesson = (lessons ?? []).find((item) => item.id === lessonId);
    if (!lesson) return;

    const initial: Record<string, { performance: string; content: string }> = {};
    for (const student of lesson.students) {
      const existing = lesson.reports.find((report) => report.studentId === student.id);
      initial[student.id] = {
        performance: existing?.performance ?? "EVOLUINDO",
        content: existing?.content ?? "",
      };
    }

    setDrafts(initial);
    setOverlay({ mode: "report", lesson });
  }

  async function saveReports(lesson: Lesson) {
    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/instructor/lessons/${lesson.id}/reports`, {
        method: "POST",
        body: JSON.stringify({
          reports: lesson.students.map((student) => ({
            studentId: student.id,
            performance: drafts[student.id]?.performance ?? "EVOLUINDO",
            content: drafts[student.id]?.content ?? "",
          })),
        }),
      });

      setOverlay(null);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Área do instrutor"
      subtitle="Inicie a aula, inclua os alunos, encerre e registre. O tempo é contado pelo servidor."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      {notifications.length > 0 ? (
        <div className="flex flex-col gap-2" role="status">
          {notifications.map((notification) => (
            <div
              key={notification.lessonId}
              className="flex flex-wrap items-center gap-3 rounded-[4px] border border-amber/30 bg-amber/10 p-4 text-sm"
            >
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                {notification.autoClosed ? "Aula encerrada automaticamente" : "Relatório pendente"}
              </span>
              <span className="text-xs text-driftwood">
                {notification.studentNames.join(", ")} ·{" "}
                {notification.endedAt ? formatWhen(notification.endedAt) : ""} ·{" "}
                {notification.minutes} min
              </span>
              <button
                type="button"
                onClick={() => openReport(notification.lessonId)}
                className="ml-auto rounded-[4px] border border-ink bg-ink px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood"
              >
                Registrar agora
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {running ? (
        <section className="flex flex-col gap-4 rounded-[4px] border border-stone bg-bone p-6 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
              aula em andamento
            </span>
            <span className="font-display text-4xl tabular-nums">
              {running.startedAt ? formatDuration(now - new Date(running.startedAt).getTime()) : "00:00:00"}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {running.students.map((student) => (
              <span
                key={student.id}
                className="rounded-[4px] border border-stone px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
              >
                {student.name}
              </span>
            ))}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void finishLesson(running)}
            className="w-fit rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
          >
            Encerrar aula
          </button>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Aulas</h2>

        {lessons === null ? (
          <p className="text-sm text-driftwood">Carregando aulas…</p>
        ) : lessons.length === 0 ? (
          <p className="text-sm text-driftwood">Nenhuma aula atribuída a você ainda.</p>
        ) : (
          lessons.map((lesson) => (
            <article
              key={lesson.id}
              className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-4 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-display text-sm font-medium tracking-[-0.01em]">
                    {lesson.students.map((student) => student.name).join(" + ") ||
                      "sem alunos"}
                  </p>
                  <p className="mt-1 text-[12px] text-mist">
                    {formatWhen(lesson.scheduledAt)} · {lesson.durationMin} min ·{" "}
                    {lesson.students.length} aluno(s)
                  </p>
                </div>

                <span className="inline-flex items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
                  {statusLabel[lesson.status] ?? lesson.status}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {lesson.status === "SCHEDULED" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(lesson.students.map((student) => student.id));
                      setOverlay({ mode: "start", lesson });
                    }}
                    className="rounded-[4px] border border-ink bg-ink px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood"
                  >
                    Iniciar aula
                  </button>
                ) : null}

                {lesson.status === "DONE" ? (
                  <button
                    type="button"
                    onClick={() => openReport(lesson.id)}
                    className="rounded-[4px] border border-stone px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
                  >
                    {lesson.reports.length > 0 ? "Editar relatórios" : "Registrar relatório"}
                  </button>
                ) : null}

                {lesson.autoClosed ? (
                  <span className="inline-flex items-center rounded-[4px] border border-crimson/40 bg-crimson/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-crimson">
                    encerrada automaticamente
                  </span>
                ) : null}
              </div>

              {lesson.reports.length > 0 ? (
                <div className="border-t border-stone pt-3">
                  {lesson.students.map((student) => {
                    const report = lesson.reports.find((item) => item.studentId === student.id);
                    if (!report) return null;

                    return (
                      <p key={student.id} className="text-[12px] leading-relaxed text-driftwood">
                        <strong>{student.name}</strong> ·{" "}
                        {report.performance ? performanceLabel[report.performance] : "—"}
                        {report.content ? ` — ${report.content}` : ""}
                      </p>
                    );
                  })}
                </div>
              ) : null}
            </article>
          ))
        )}
      </section>

      {overlay ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-5 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="overlay-title"
        >
          <div className="flex max-h-[88vh] w-full max-w-[540px] flex-col gap-4 overflow-auto rounded-[8px] border border-stone bg-bone p-6 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="overlay-title" className="font-display text-xl font-medium leading-snug tracking-[-0.01em]">
                  {overlay.mode === "start" ? "Iniciar aula" : "Registro da aula"}
                </h2>
                <p className="mt-1 text-xs text-driftwood">
                  {overlay.lesson.students.length} aluno(s) · {formatWhen(overlay.lesson.scheduledAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverlay(null)}
                aria-label="Fechar"
                className="grid h-9 w-9 place-items-center rounded-[4px] border border-stone text-ash transition-colors hover:bg-linen hover:text-ink"
              >
                ✕
              </button>
            </div>

            {overlay.mode === "start" ? (
              <>
                <div className="flex flex-col gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                    Quem está na aula
                  </span>
                  <div className="flex max-h-[260px] flex-col gap-2 overflow-auto">
                    {students.map((student) => {
                      const checked = selected.includes(student.id);
                      return (
                        <label
                          key={student.id}
                          className="flex cursor-pointer items-center gap-3 rounded-[4px] border border-stone px-4 py-2 transition-colors hover:border-ash"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelected((current) =>
                                checked
                                  ? current.filter((id) => id !== student.id)
                                  : [...current, student.id],
                              )
                            }
                            className="h-5 w-5 accent-[var(--color-ink)]"
                          />
                          <span className="text-sm">{student.name}</span>
                          {student.category ? (
                            <span className="ml-auto text-[11px] text-mist">
                              {student.category}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy || selected.length === 0}
                  onClick={() => void startLesson(overlay.lesson)}
                  className="rounded-[4px] border border-ink bg-ink px-5 py-3 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-50"
                >
                  Iniciar com {selected.length} aluno(s)
                </button>
              </>
            ) : (
              <>
                {overlay.lesson.students.map((student) => (
                  <div
                    key={student.id}
                    className="flex flex-col gap-2 border-t border-stone pt-3 first:border-0 first:pt-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-sm font-medium tracking-[-0.01em]">{student.name}</span>
                      <select
                        value={drafts[student.id]?.performance ?? "EVOLUINDO"}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [student.id]: {
                              performance: event.target.value,
                              content: current[student.id]?.content ?? "",
                            },
                          }))
                        }
                        className="rounded-[4px] border border-stone bg-parchment px-3 py-1.5 text-xs text-ink outline-none transition-colors hover:border-ash focus:border-ink"
                        aria-label={`Desempenho de ${student.name}`}
                      >
                        <option value="EVOLUINDO">Evoluindo bem</option>
                        <option value="ATENCAO">Precisa de atenção</option>
                        <option value="APTO">Apto para o exame</option>
                      </select>
                    </div>

                    <textarea
                      value={drafts[student.id]?.content ?? ""}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [student.id]: {
                            performance: current[student.id]?.performance ?? "EVOLUINDO",
                            content: event.target.value,
                          },
                        }))
                      }
                      rows={2}
                      maxLength={2000}
                      placeholder="Relatório (opcional)"
                      aria-label={`Relatório de ${student.name}`}
                      className="w-full resize-y rounded-[4px] border border-stone bg-parchment px-4 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink"
                    />
                  </div>
                ))}

                <div className="flex flex-wrap justify-end gap-2 border-t border-stone pt-3">
                  <button
                    type="button"
                    onClick={() => setOverlay(null)}
                    className="rounded-[4px] border border-stone px-4 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
                  >
                    Agora não
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void saveReports(overlay.lesson)}
                    className="rounded-[4px] border border-ink bg-ink px-5 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
                  >
                    {busy ? "Salvando…" : "Salvar relatórios"}
                  </button>
                </div>

                <p className="text-[11px] text-mist">
                  Nada é obrigatório: salvar sem texto mantém a aula com o tempo registrado.
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}
    </AreaShell>
  );
}
