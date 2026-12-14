import { useCallback, useEffect, useState } from "react";
import { formatCentsToBRL } from "@destak/shared";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Charge = {
  id: string;
  publicToken: string;
  buyerName: string;
  method: string;
  status: string;
  chargebackStatus: string | null;
  chargebackReason: string | null;
  amountCents: number;
  dueDate: string | null;
  paidAt: string | null;
  createdAt: string;
  invoiceUrl: string | null;
  planName: string | null;
  description: string | null;
  kind: string;
  installments: number;
  refunds: { id: string; amountCents: number; status: string }[];
};

type RefundPreview = {
  daysSincePaid: number;
  retentionPercent: number;
  retainedCents: number;
  refundableCents: number;
};

const statusLabel: Record<string, string> = {
  PENDING: "em aberto",
  PAID: "pago",
  OVERDUE: "vencido",
  CANCELED: "cancelado",
  REFUNDED: "estornado",
  PARTIALLY_REFUNDED: "estorno parcial",
};

const methodLabel: Record<string, string> = {
  PIX: "Pix",
  BOLETO: "Boleto",
  CREDIT_CARD: "Cartão",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
}

function toCents(value: string): number {
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

type StudentOption = { id: string; name: string };

export function AdminCharges() {
  const [charges, setCharges] = useState<Charge[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refundTarget, setRefundTarget] = useState<{ charge: Charge; preview: RefundPreview } | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Charge[]>("/admin/charges");
      // Inadimplentes (vencidos) primeiro, depois em aberto, depois o resto.
      const rank = (status: string) =>
        status === "OVERDUE" ? 0 : status === "PENDING" ? 1 : 2;
      setCharges([...data].sort((a, b) => rank(a.status) - rank(b.status)));
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
    void apiFetch<StudentOption[]>("/admin/students")
      .then(setStudents)
      .catch(() => setStudents([]));
  }, [load]);

  async function createCharge(form: FormData) {
    setBusy(true);
    setError(null);
    setFeedback(null);

    try {
      await apiFetch("/admin/charges", {
        method: "POST",
        body: JSON.stringify({
          studentId: String(form.get("studentId") ?? ""),
          description: String(form.get("description") ?? "").trim(),
          amountCents: toCents(String(form.get("amount") ?? "")),
          dueDate: String(form.get("dueDate") ?? ""),
          installments: Number(form.get("installments") ?? 1),
          method: String(form.get("method") ?? "BOLETO"),
        }),
      });

      setFeedback("Cobrança emitida. O aluno já consegue vê-la na área dele.");
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function markPaid(charge: Charge) {
    if (!window.confirm(`Confirmar recebimento de ${formatCentsToBRL(charge.amountCents)}?`)) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/charges/${charge.id}/mark-paid`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(charge: Charge) {
    const motivo = window.prompt("Motivo do cancelamento (10 a 300 caracteres):");
    if (!motivo) return;

    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/charges/${charge.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: motivo }),
      });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function openRefund(charge: Charge) {
    setBusy(true);
    setError(null);

    try {
      const preview = await apiFetch<RefundPreview>(`/admin/charges/${charge.id}/refund-preview`);
      setRefundTarget({ charge, preview });
      setReason("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRefund() {
    if (!refundTarget) return;

    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/charges/${refundTarget.charge.id}/refund`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setRefundTarget(null);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Cobranças"
      subtitle="Baixa manual, cancelamento e estorno. O estorno só é dado como concluído quando o Asaas confirma."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-4 border-b border-stone pb-8">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Nova cobrança</h2>
        <p className="max-w-[70ch] text-[12px] text-driftwood">
          Para aluno que não passou pelo site: matrícula no balcão, aula extra ou parcela
          negociada. Só o admin emite cobrança avulsa.
        </p>

        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void createCharge(new FormData(form));
            form.reset();
          }}
        >
          <label className="flex flex-col gap-1.5 lg:col-span-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Aluno</span>
            <select
              name="studentId"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            >
              <option value="">Selecione</option>
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Valor (R$)
            </span>
            <input
              name="amount"
              required
              inputMode="decimal"
              placeholder="1900,00"
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <label className="flex flex-col gap-1.5 lg:col-span-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Descrição (aparece no boleto)
            </span>
            <input
              name="description"
              required
              minLength={3}
              maxLength={120}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Vencimento</span>
            <input
              name="dueDate"
              type="date"
              required
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Parcelas</span>
            <input
              name="installments"
              type="number"
              min={1}
              max={12}
              defaultValue={1}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
              Forma de pagamento
            </span>
            <select
              name="method"
              defaultValue="BOLETO"
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            >
              <option value="BOLETO">Boleto</option>
              <option value="PIX">Pix</option>
            </select>
          </label>

          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={busy}
              className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {busy ? "Emitindo…" : "Emitir cobrança"}
            </button>
            {feedback ? (
              <span role="status" className="ml-3 text-[12px] text-driftwood">
                {feedback}
              </span>
            ) : null}
          </div>
        </form>
      </section>

      {charges === null ? (
        <p className="text-sm text-driftwood">Carregando cobranças…</p>
      ) : charges.length === 0 ? (
        <p className="text-sm text-driftwood">
          Nenhuma cobrança ainda. Elas aparecem aqui quando alguém compra um plano pelo site.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {charges.map((charge) => {
            const open = charge.status === "PENDING" || charge.status === "OVERDUE";
            const paid = charge.status === "PAID";

            const overdue = charge.status === "OVERDUE";

            return (
              <article
                key={charge.id}
                className={
                  overdue
                    ? "flex flex-col gap-3 rounded-[4px] border border-crimson/50 bg-crimson/10 p-4 text-sm"
                    : "flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-4 text-sm"
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-sm font-medium tracking-[-0.01em]">{charge.buyerName}</p>
                    <p className="mt-1 text-[12px] text-mist">
                      {charge.description ?? charge.planName ?? "Cobrança"}
                      {charge.installments > 1 ? ` · ${charge.installments}x` : ""} ·{" "}
                      {methodLabel[charge.method] ?? charge.method} ·{" "}
                      {paid ? `pago em ${formatDate(charge.paidAt)}` : `vence ${formatDate(charge.dueDate)}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-display text-lg font-medium tracking-[-0.01em]">{formatCentsToBRL(charge.amountCents)}</span>
                    <span
                      className={
                        overdue
                          ? "inline-flex items-center rounded-[4px] bg-crimson px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.004em] text-parchment"
                          : "inline-flex items-center rounded-[4px] border border-linen bg-linen px-3 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink"
                      }
                    >
                      {overdue ? "inadimplente" : statusLabel[charge.status] ?? charge.status}
                    </span>
                    {charge.chargebackStatus ? (
                      <span
                        className="inline-flex items-center rounded-[4px] bg-crimson px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.004em] text-parchment"
                        title={charge.chargebackReason ?? undefined}
                      >
                        chargeback {charge.chargebackStatus}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/pagamento/${charge.publicToken}`}
                    className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
                  >
                    Ver cobrança
                  </a>

                  {open ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void markPaid(charge)}
                        className="rounded-[4px] border border-ink bg-ink px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-50"
                      >
                        Marcar recebido
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void cancel(charge)}
                        className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : null}

                  {paid ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void openRefund(charge)}
                      className="rounded-[4px] border border-crimson px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-crimson disabled:opacity-50"
                    >
                      Estornar
                    </button>
                  ) : null}

                  {charge.refunds.length > 0 ? (
                    <span className="text-[11px] text-mist">
                      estorno: {formatCentsToBRL(charge.refunds[0]?.amountCents ?? 0)} (
                      {charge.refunds[0]?.status})
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {refundTarget ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-5 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-title"
        >
          <div className="flex w-full max-w-[480px] flex-col gap-4 rounded-[8px] border border-stone bg-bone p-6 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)]">
            <h2 id="refund-title" className="font-display text-xl font-medium leading-snug tracking-[-0.01em]">
              Estornar cobrança
            </h2>

            <div className="flex flex-col gap-1.5 text-sm">
              <p className="text-driftwood">
                Pago em {formatDate(refundTarget.charge.paidAt)} ·{" "}
                {refundTarget.preview.daysSincePaid} dia(s)
              </p>
              <p className="text-driftwood">
                Valor pago: {formatCentsToBRL(refundTarget.charge.amountCents)}
              </p>
              <p className="text-driftwood">
                Retenção ({refundTarget.preview.retentionPercent}%):{" "}
                {formatCentsToBRL(refundTarget.preview.retainedCents)}
              </p>
              <p className="font-display text-xl">
                Devolver: {formatCentsToBRL(refundTarget.preview.refundableCents)}
              </p>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                Motivo (10 a 300 caracteres)
              </span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                className="w-full resize-y rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
              />
            </label>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded-[4px] border border-stone px-4 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={busy || reason.trim().length < 10}
                onClick={() => void confirmRefund()}
                className="rounded-[4px] border border-crimson bg-crimson px-5 py-2 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Estornando…" : "Confirmar estorno"}
              </button>
            </div>

            <p className="text-[11px] text-mist">
              Se o Asaas não confirmar, a cobrança continua como paga.
            </p>
          </div>
        </div>
      ) : null}
    </AreaShell>
  );
}
