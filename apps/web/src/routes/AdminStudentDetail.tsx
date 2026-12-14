import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatCentsToBRL } from "@destak/shared";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type StudentDetail = {
  id: string;
  cpf: string;
  phone: string;
  consentWhatsapp: boolean;
  notes: string | null;
  user: { id: string; name: string; email: string; status: string };
  enrollments: {
    id: string;
    status: string;
    contractedLessons: number;
    contractedPriceCents: number;
    startedAt: string;
    plan: { name: string; category: string };
  }[];
  lessons: {
    id: string;
    scheduledAt: string;
    startedAt: string | null;
    endedAt: string | null;
    durationMin: number;
    status: string;
    type: string;
    cancelReason: string | null;
    instructorName: string;
  }[];
};

type Progress = {
  contracted: number;
  done: number;
  absent: number;
  scheduled: number;
  remaining: number;
};

type WeeklyDay = { weekday: number; label: string; minutes: number };

const statusLabel: Record<string, string> = {
  SCHEDULED: "agendada",
  IN_PROGRESS: "em andamento",
  DONE: "realizada",
  ABSENT: "falta",
  CANCELED: "cancelada",
  RESCHEDULED: "remarcada",
};

const statusStudent: Record<string, string> = {
  ACTIVE: "ativo",
  PENDING: "aguardando acesso",
  BLOCKED: "bloqueado",
  INACTIVE: "inativo",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível carregar. Tente de novo.";
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function minutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h${m > 0 ? `${m}min` : ""}` : `${m}min`;
}

export function AdminStudentDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [weekly, setWeekly] = useState<WeeklyDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // edição
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // exclusão
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleteInfo, setDeleteInfo] = useState<{ charges: number } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;

    try {
      const [detailData, progressData, weeklyData] = await Promise.all([
        apiFetch<StudentDetail>(`/admin/students/${id}`),
        apiFetch<Progress>(`/admin/reports/students/${id}/progress`),
        apiFetch<{ days: WeeklyDay[] }>(`/admin/reports/weekly-study?studentId=${id}`),
      ]);

      setDetail(detailData);
      setProgress(progressData);
      setWeekly(weeklyData.days);
      setForm({
        name: detailData.user.name,
        email: detailData.user.email,
        cpf: detailData.cpf,
        phone: detailData.phone,
      });
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleConsent() {
    if (!detail) return;

    setBusy(true);
    setFeedback(null);

    try {
      await apiFetch(`/admin/students/${detail.id}`, {
        method: "PATCH",
        body: JSON.stringify({ consentWhatsapp: !detail.consentWhatsapp }),
      });
      setFeedback(
        detail.consentWhatsapp
          ? "Consentimento de WhatsApp removido."
          : "Consentimento registrado: o aluno passa a receber avisos de aula.",
      );
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function saveForm(event: React.FormEvent) {
    event.preventDefault();
    if (!detail) return;

    setSaving(true);
    setError(null);
    setFeedback(null);

    try {
      await apiFetch(`/admin/students/${detail.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          cpf: (form.cpf ?? "").replace(/\D/g, ""),
          phone: (form.phone ?? "").replace(/\D/g, ""),
        }),
      });
      setFeedback("Dados salvos.");
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function openDeleteConfirm() {
    if (!detail) return;
    try {
      // conta as cobranças para saber o modo (anonimizar vs apagar)
      const charges = await apiFetch<{ length: number }>(`/me/charges`).catch(() => null);
      setDeleteInfo({ charges: charges ? charges.length : 0 });
    } catch {
      setDeleteInfo({ charges: 0 });
    }
    setConfirmOpen(true);
    setConfirmText("");
  }

  async function confirmDelete() {
    if (!detail || confirmText !== "EXCLUIR") return;

    setBusy(true);
    setError(null);

    try {
      const result = await apiFetch<{ mode: "anonymized" | "deleted"; fiscalRetentionYears?: number }>(
        `/admin/students/${detail.id}`,
        { method: "DELETE" },
      );
      navigate("/admin/alunos", {
        replace: true,
        state: {
          flash:
            result.mode === "anonymized"
              ? `Cadastro anonimizado. Registros fiscais mantidos por ${result.fiscalRetentionYears ?? 5} anos (LGPD).`
              : "Cadastro excluído permanentemente.",
        },
      });
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  const maxMinutes = useMemo(
    () => Math.max(60, ...(weekly ?? []).map((day) => day.minutes)),
    [weekly],
  );

  if (error && !detail) {
    return (
      <AreaShell title="Ficha do aluno" subtitle="">
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
        <Link to="/admin/alunos" className="text-sm underline underline-offset-4">
          Voltar para a lista de alunos
        </Link>
      </AreaShell>
    );
  }

  if (!detail) {
    return (
      <AreaShell title="Ficha do aluno" subtitle="">
        <p className="text-sm text-driftwood">Carregando…</p>
      </AreaShell>
    );
  }

  const enrollment = detail.enrollments.find((item) => item.status === "ACTIVE") ?? null;

  return (
    <AreaShell
      title="Ficha do aluno"
      subtitle="Dados, matrícula, aulas e progresso. O gráfico usa as aulas com presença registrada."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[4px] border border-stone bg-bone p-5 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)] lg:col-span-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Dados do aluno</p>
          <form onSubmit={saveForm} className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Nome</span>
              <input
                value={form.name ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">E-mail (login)</span>
              <input
                type="email"
                value={form.email ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">CPF</span>
              <input
                value={form.cpf ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))}
                className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Telefone / WhatsApp</span>
              <input
                value={form.phone ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-[4px] border border-ink bg-ink px-4 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
              >
                {saving ? "Salvando…" : "Salvar alterações"}
              </button>
            </div>
          </form>
        </div>

        <div className="rounded-[4px] border border-stone bg-bone p-5 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
          <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Matrícula ativa</p>
          <p className="mt-1 font-display text-base font-medium leading-snug tracking-[-0.01em]">
            {enrollment ? enrollment.plan.name : "sem matrícula ativa"}
          </p>
          {enrollment ? (
            <p className="mt-1 text-[12px] text-mist">
              {enrollment.plan.category} · {formatCentsToBRL(enrollment.contractedPriceCents)} ·{" "}
              {enrollment.contractedLessons} aulas contratadas
            </p>
          ) : null}
        </div>

        <div className="rounded-[4px] border border-stone bg-bone p-5 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
          <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Situação</p>
          <p className="mt-1 font-display text-base font-medium tracking-[-0.01em]">
            {statusStudent[detail.user.status] ?? detail.user.status}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void toggleConsent()}
            className="mt-2 rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink disabled:opacity-50"
          >
            {detail.consentWhatsapp ? "Remover consentimento de WhatsApp" : "Registrar consentement de WhatsApp"}
          </button>
          {feedback ? <p className="mt-1 text-[11px] text-driftwood">{feedback}</p> : null}
        </div>
      </section>

      <section className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-crimson">Zona de perigo</p>
        <p className="mt-2 max-w-[70ch] text-[12px] leading-relaxed text-driftwood">
          Excluir o cadastro é irreversível. Se o aluno tem cobranças registradas, os dados pessoais
          são <b>anonimizados</b> e os registros fiscais ficam 5 anos (art. 16, II, LGPD). Sem
          cobranças, o cadastro é apagado de vez e o acesso acaba na hora.
        </p>
        <button
          type="button"
          onClick={() => void openDeleteConfirm()}
          className="mt-3 rounded-[4px] border border-crimson px-4 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-crimson transition-colors hover:bg-crimson/10"
        >
          Excluir cadastro…
        </button>
      </section>

      {confirmOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar exclusão do cadastro"
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="w-full max-w-[520px] rounded-[8px] border border-crimson/40 bg-bone p-6 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg font-medium tracking-[-0.01em] text-crimson">
              Excluir cadastro de {detail.user.name}?
            </h2>
            <p className="mt-3 text-[13px] leading-relaxed text-driftwood">
              {deleteInfo && deleteInfo.charges > 0
                ? `O aluno tem ${deleteInfo.charges} cobrança(s) registrada(s), então o sistema vai anonimizar os dados pessoais e manter os registros fiscais por 5 anos: nome, e-mail, CPF, telefone e responsável viram “removido”; o acesso ao painel encerra na hora.`
                : "O aluno não tem cobranças registradas, então o cadastro será apagado permanentemente, junto com aulas, matrícula e acesso."}
            </p>
            <p className="mt-3 text-[13px] text-driftwood">
              Para confirmar, digite <b>EXCLUIR</b>:
            </p>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="EXCLUIR"
              className="mt-2 w-full rounded-[4px] border border-crimson/50 bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist focus:border-crimson"
            />
            <div className="mt-4 flex gap-3">
              <button
                type="button"
                disabled={busy || confirmText !== "EXCLUIR"}
                onClick={() => void confirmDelete()}
                className="rounded-[4px] border border-crimson bg-crimson px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Excluindo…" : "Confirmar exclusão"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-[4px] border border-stone px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Progresso</h2>

        {progress ? (
          <div className="grid gap-4 sm:grid-cols-4">
            {[
              { label: "contratadas", value: progress.contracted },
              { label: "realizadas", value: progress.done },
              { label: "faltas", value: progress.absent },
              { label: "restantes", value: progress.remaining },
            ].map((item) => (
              <div key={item.label} className="rounded-[4px] border border-stone bg-bone p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">{item.label}</p>
                <p className="mt-1 font-display text-[28px] font-medium leading-none tracking-[-0.02em]">{item.value}</p>
              </div>
            ))}
          </div>
        ) : null}

        <div className="rounded-[4px] border border-stone bg-bone p-5 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
          <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
            Estudo por dia da semana (últimos 30 dias)
          </p>

          {weekly === null ? (
            <p className="mt-3 text-sm text-driftwood">Carregando…</p>
          ) : (
            <div className="mt-4 flex flex-col gap-2" role="img" aria-label="Gráfico de horas por dia da semana">
              {weekly.map((day) => (
                <div key={day.weekday} className="flex items-center gap-3">
                  <span className="w-10 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">{day.label}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded-[4px] border border-stone bg-linen">
                    <div
                      className="h-full bg-forest"
                      style={{ width: `${(day.minutes / maxMinutes) * 100}%` }}
                    />
                  </div>
                  <span className="w-14 text-right text-[11px] tabular-nums text-driftwood">
                    {minutesLabel(day.minutes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Aulas</h2>

        {detail.lessons.length === 0 ? (
          <p className="text-sm text-driftwood">Nenhuma aula registrada para este aluno.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {detail.lessons.map((lesson) => (
              <article
                key={lesson.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-stone bg-bone p-4 text-sm"
              >
                <div>
                  <p className="font-display text-sm font-medium tracking-[-0.01em]">{formatWhen(lesson.scheduledAt)}</p>
                  <p className="mt-1 text-[12px] text-mist">
                    {lesson.instructorName} · {lesson.durationMin} min
                    {lesson.startedAt && lesson.endedAt
                      ? ` · realizado em ${minutesLabel(
                          Math.round(
                            (new Date(lesson.endedAt).getTime() -
                              new Date(lesson.startedAt).getTime()) /
                              60000,
                          ),
                        )}`
                      : ""}
                    {lesson.cancelReason ? ` · motivo: ${lesson.cancelReason}` : ""}
                  </p>
                </div>
                <span className="inline-flex items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
                  {statusLabel[lesson.status] ?? lesson.status}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>
    </AreaShell>
  );
}
