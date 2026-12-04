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
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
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
        <p className="text-sm opacity-70">Carregando…</p>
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
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[6px] bg-spice p-5 lg:col-span-2">
          <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">Dados do aluno</p>
          <form onSubmit={saveForm} className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-60">Nome</span>
              <input
                value={form.name ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-60">E-mail (login)</span>
              <input
                type="email"
                value={form.email ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-60">CPF</span>
              <input
                value={form.cpf ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))}
                className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-60">Telefone / WhatsApp</span>
              <input
                value={form.phone ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-gold px-4 py-2 font-display text-[11px] uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
              >
                {saving ? "Salvando…" : "Salvar alterações"}
              </button>
            </div>
          </form>
        </div>

        <div className="rounded-[6px] bg-spice p-5">
          <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">Matrícula ativa</p>
          <p className="mt-1 font-display text-lg uppercase leading-tight">
            {enrollment ? enrollment.plan.name : "sem matrícula ativa"}
          </p>
          {enrollment ? (
            <p className="mt-1 text-[12px] opacity-70">
              {enrollment.plan.category} · {formatCentsToBRL(enrollment.contractedPriceCents)} ·{" "}
              {enrollment.contractedLessons} aulas contratadas
            </p>
          ) : null}
        </div>

        <div className="rounded-[6px] bg-spice p-5">
          <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">Situação</p>
          <p className="mt-1 font-display text-lg uppercase">
            {statusStudent[detail.user.status] ?? detail.user.status}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void toggleConsent()}
            className="mt-2 rounded-full border border-cardamom px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
          >
            {detail.consentWhatsapp ? "Remover consentimento de WhatsApp" : "Registrar consentement de WhatsApp"}
          </button>
          {feedback ? <p className="mt-1 text-[11px] opacity-80">{feedback}</p> : null}
        </div>
      </section>

      <section className="rounded-[6px] border border-chili/60 bg-chili/10 p-5">
        <p className="text-[10px] uppercase tracking-[0.12em] text-[#ffb3c9]">Zona de perigo</p>
        <p className="mt-2 max-w-[70ch] text-[12px] leading-relaxed opacity-85">
          Excluir o cadastro é irreversível. Se o aluno tem cobranças registradas, os dados pessoais
          são <b>anonimizados</b> e os registros fiscais ficam 5 anos (art. 16, II, LGPD). Sem
          cobranças, o cadastro é apagado de vez e o acesso acaba na hora.
        </p>
        <button
          type="button"
          onClick={() => void openDeleteConfirm()}
          className="mt-3 rounded-full border border-chili px-4 py-2 font-display text-[11px] uppercase tracking-[0.1em] text-[#ffb3c9] hover:bg-chili/20"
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
            className="w-full max-w-[520px] rounded-[10px] border border-chili bg-clove p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-xl uppercase text-[#ffb3c9]">
              Excluir cadastro de {detail.user.name}?
            </h2>
            <p className="mt-3 text-[13px] leading-relaxed opacity-90">
              {deleteInfo && deleteInfo.charges > 0
                ? `O aluno tem ${deleteInfo.charges} cobrança(s) registrada(s), então o sistema vai anonimizar os dados pessoais e manter os registros fiscais por 5 anos: nome, e-mail, CPF, telefone e responsável viram “removido”; o acesso ao painel encerra na hora.`
                : "O aluno não tem cobranças registradas, então o cadastro será apagado permanentemente, junto com aulas, matrícula e acesso."}
            </p>
            <p className="mt-3 text-[13px] opacity-90">
              Para confirmar, digite <b>EXCLUIR</b>:
            </p>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="EXCLUIR"
              className="mt-2 w-full rounded-full border border-chili bg-transparent px-4 py-3 text-sm outline-none focus:border-gold"
            />
            <div className="mt-4 flex gap-3">
              <button
                type="button"
                disabled={busy || confirmText !== "EXCLUIR"}
                onClick={() => void confirmDelete()}
                className="rounded-full border border-chili bg-chili/20 px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-[#ffb3c9] hover:bg-chili/30 disabled:opacity-50"
              >
                {busy ? "Excluindo…" : "Confirmar exclusão"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-full border border-cardamom px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] hover:bg-gold/10"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-2xl uppercase">Progresso</h2>

        {progress ? (
          <div className="grid gap-4 sm:grid-cols-4">
            {[
              { label: "contratadas", value: progress.contracted },
              { label: "realizadas", value: progress.done },
              { label: "faltas", value: progress.absent },
              { label: "restantes", value: progress.remaining },
            ].map((item) => (
              <div key={item.label} className="rounded-[6px] bg-spice p-4">
                <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">{item.label}</p>
                <p className="mt-1 font-display text-3xl leading-none">{item.value}</p>
              </div>
            ))}
          </div>
        ) : null}

        <div className="rounded-[6px] bg-spice p-5">
          <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">
            Estudo por dia da semana (últimos 30 dias)
          </p>

          {weekly === null ? (
            <p className="mt-3 text-sm opacity-70">Carregando…</p>
          ) : (
            <div className="mt-4 flex flex-col gap-2" role="img" aria-label="Gráfico de horas por dia da semana">
              {weekly.map((day) => (
                <div key={day.weekday} className="flex items-center gap-3">
                  <span className="w-10 text-[11px] uppercase opacity-70">{day.label}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded-full bg-clove">
                    <div
                      className="h-full rounded-full bg-gold"
                      style={{ width: `${(day.minutes / maxMinutes) * 100}%` }}
                    />
                  </div>
                  <span className="w-14 text-right text-[11px] tabular-nums opacity-80">
                    {minutesLabel(day.minutes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl uppercase">Aulas</h2>

        {detail.lessons.length === 0 ? (
          <p className="text-sm opacity-70">Nenhuma aula registrada para este aluno.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {detail.lessons.map((lesson) => (
              <article
                key={lesson.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] bg-spice p-4 text-sm"
              >
                <div>
                  <p className="font-display text-base uppercase">{formatWhen(lesson.scheduledAt)}</p>
                  <p className="mt-1 text-[12px] opacity-70">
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
                <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-85">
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
