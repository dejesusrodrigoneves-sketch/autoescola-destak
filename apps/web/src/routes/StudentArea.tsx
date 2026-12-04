import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Summary = {
  student: { name: string; cpf: string; phone: string };
  enrollment: {
    id: string;
    contractedLessons: number;
    plan: { name: string; category: string };
  } | null;
  nextLesson: {
    id: string;
    scheduledAt: string;
    durationMin: number;
    instructor: { name: string };
  } | null;
  counts: { done: number; absent: number; scheduled: number; contracted: number };
};

type Lesson = {
  id: string;
  scheduledAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMin: number;
  status: string;
  type: string;
  cancelReason: string | null;
  instructorName: string;
  report: { content: string; performance: string | null; updatedAt: string } | null;
};

const performanceLabel: Record<string, string> = {
  EVOLUINDO: "Evoluindo bem",
  ATENCAO: "Precisa de atenção",
  APTO: "Apto para o exame",
};

type Charge = {
  id: string;
  publicToken: string;
  kind: string;
  method: string;
  status: string;
  amountCents: number;
  installments: number;
  dueDate: string | null;
  paidAt: string | null;
  invoiceUrl: string | null;
  description: string | null;
};

const chargeStatusLabel: Record<string, string> = {
  PENDING: "em aberto",
  PAID: "pago",
  OVERDUE: "vencido",
  CANCELED: "cancelado",
  REFUNDED: "estornado",
  PARTIALLY_REFUNDED: "estorno parcial",
};

function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDay(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
}

const statusLabel: Record<string, string> = {
  SCHEDULED: "agendada",
  DONE: "realizada",
  ABSENT: "falta",
  CANCELED: "cancelada",
  RESCHEDULED: "remarcada",
};

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function StudentArea() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [charges, setCharges] = useState<Charge[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [summaryData, lessonsData, chargesData] = await Promise.all([
        apiFetch<Summary>("/me/summary"),
        apiFetch<Lesson[]>("/me/lessons"),
        apiFetch<Charge[]>("/me/charges"),
      ]);
      setSummary(summaryData);
      setLessons(lessonsData);
      setCharges(chargesData);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Não foi possível carregar sua área agora.",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AreaShell
      title="Área do aluno"
      subtitle="Suas aulas e o seu progresso. A análise do instrutor aparece depois de cada aula realizada."
    >
      {error ? (
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      {summary === null ? (
        <p className="text-sm opacity-70">Carregando…</p>
      ) : summary.enrollment === null ? (
        <div className="rounded-[6px] bg-spice p-6">
          <p className="font-display text-xl uppercase">Matrícula não liberada</p>
          <p className="mt-2 max-w-[52ch] text-sm leading-relaxed opacity-80">
            Assim que a autoescola concluir sua matrícula, suas aulas aparecem aqui.
          </p>
        </div>
      ) : (
        <>
          {/* Barra de progresso no topo */}
          <div className="rounded-[6px] bg-spice p-5 mb-6">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                Seu progresso
              </p>
              <p className="text-[11px] opacity-65">
                {summary.counts.done} de {summary.counts.contracted} aulas realizadas
                {summary.counts.scheduled > 0
                  ? ` · ${summary.counts.scheduled} agendada(s)`
                  : ""}
                {summary.counts.absent > 0 ? ` · {summary.counts.absent} falta(s)` : ""}
              </p>
            </div>
            <div className="h-3 w-full rounded-full bg-clove overflow-hidden">
              <div
                className="h-full rounded-full bg-gold transition-all duration-500"
                style={{
                  width: `${summary.counts.contracted > 0
                    ? Math.min(100, Math.round((summary.counts.done / summary.counts.contracted) * 100))
                    : 0}%`,
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-[6px] bg-spice p-5">
              <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">Próxima aula</p>
              <p className="mt-2 font-display text-lg leading-tight">
                {summary.nextLesson ? formatWhen(summary.nextLesson.scheduledAt) : "Nenhuma agendada"}
              </p>
              {summary.nextLesson ? (
                <p className="mt-1 text-[12px] opacity-70">
                  com {summary.nextLesson.instructor.name}
                </p>
              ) : null}
            </div>

            <div className="rounded-[6px] bg-spice p-5">
              <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">Plano</p>
              <p className="mt-2 font-display text-lg leading-tight">
                {summary.enrollment.plan.name}
              </p>
              <p className="mt-1 text-[12px] opacity-70">
                {summary.enrollment.plan.category}
              </p>
            </div>

            <div className="rounded-[6px] bg-spice p-5">
              <p className="text-[10px] uppercase tracking-[0.12em] opacity-70">Aulas</p>
              <p className="mt-2 font-display text-lg leading-tight">
                {summary.counts.done} de {summary.counts.contracted}
              </p>
              <p className="mt-1 text-[12px] opacity-70">
                {summary.counts.scheduled} agendadas · {summary.counts.absent} faltas
              </p>
            </div>
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="font-display text-2xl uppercase">Meus pagamentos</h2>

            {charges === null ? (
              <p className="text-sm opacity-70">Carregando pagamentos…</p>
            ) : charges.length === 0 ? (
              <p className="text-sm opacity-70">Nenhuma cobrança registrada.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {charges.map((charge) => {
                  const open = charge.status === "PENDING" || charge.status === "OVERDUE";

                  return (
                    <article
                      key={charge.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] bg-spice p-4 text-sm"
                    >
                      <div>
                        <p className="font-display text-base uppercase">
                          {formatMoney(charge.amountCents)}
                          {charge.installments > 1 ? ` · ${charge.installments}x` : ""}
                        </p>
                        <p className="mt-1 text-[12px] opacity-70">
                          {charge.description ?? "Cobrança"} ·{" "}
                          {open
                            ? `vence em ${formatDay(charge.dueDate)}`
                            : `pago em ${formatDay(charge.paidAt)}`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-85">
                          {chargeStatusLabel[charge.status] ?? charge.status}
                        </span>

                        {open ? (
                          <a
                            href={`/pagamento/${charge.publicToken}`}
                            className="rounded-full bg-gold px-4 py-1.5 font-display text-[10px] uppercase tracking-[0.1em] text-clove"
                          >
                            Pagar
                          </a>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-display text-2xl uppercase">Minhas aulas</h2>

            {lessons === null ? (
              <p className="text-sm opacity-70">Carregando aulas…</p>
            ) : lessons.length === 0 ? (
              <p className="text-sm opacity-70">
                Nenhuma aula registrada ainda. A autoescola agenda para você.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {lessons.map((lesson) => (
                  <article key={lesson.id} className="rounded-[6px] bg-spice p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-base uppercase">
                        {formatWhen(lesson.scheduledAt)}
                      </span>
                      <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-85">
                        {statusLabel[lesson.status] ?? lesson.status}
                      </span>
                    </div>

                    <p className="mt-1 text-[12px] opacity-70">
                      {lesson.durationMin} min · {lesson.instructorName}
                    </p>

                    {lesson.cancelReason ? (
                      <p className="mt-2 text-[12px] opacity-80">
                        Motivo do cancelamento: {lesson.cancelReason}
                      </p>
                    ) : null}

                    {lesson.report ? (
                      <div className="mt-3 border-t border-dotted border-gold/25 pt-3">
                        <p className="text-[10px] uppercase tracking-[0.12em] opacity-65">
                          Relatório do instrutor
                          {lesson.report.performance
                            ? ` · ${performanceLabel[lesson.report.performance] ?? ""}`
                            : ""}
                        </p>
                        {lesson.report.content ? (
                          <p className="mt-1 leading-relaxed opacity-90">{lesson.report.content}</p>
                        ) : (
                          <p className="mt-1 text-[12px] opacity-70">
                            Aula registrada sem observações.
                          </p>
                        )}
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </AreaShell>
  );
}