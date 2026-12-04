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
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-4 border-b border-dotted border-gold/40 pb-8">
        <h2 className="font-display text-2xl uppercase">Nova cobrança</h2>
        <p className="max-w-[70ch] text-[12px] opacity-70">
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
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Aluno</span>
            <select
              name="studentId"
              required
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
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
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Valor (R$)
            </span>
            <input
              name="amount"
              required
              inputMode="decimal"
              placeholder="1900,00"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <label className="flex flex-col gap-1.5 lg:col-span-2">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Descrição (aparece no boleto)
            </span>
            <input
              name="description"
              required
              minLength={3}
              maxLength={120}
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Vencimento</span>
            <input
              name="dueDate"
              type="date"
              required
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Parcelas</span>
            <input
              name="installments"
              type="number"
              min={1}
              max={12}
              defaultValue={1}
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Forma de pagamento
            </span>
            <select
              name="method"
              defaultValue="BOLETO"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            >
              <option value="BOLETO">Boleto</option>
              <option value="PIX">Pix</option>
            </select>
          </label>

          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
            >
              {busy ? "Emitindo…" : "Emitir cobrança"}
            </button>
            {feedback ? (
              <span role="status" className="ml-3 text-[12px] opacity-85">
                {feedback}
              </span>
            ) : null}
          </div>
        </form>
      </section>

      {charges === null ? (
        <p className="text-sm opacity-70">Carregando cobranças…</p>
      ) : charges.length === 0 ? (
        <p className="text-sm opacity-70">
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
                    ? "flex flex-col gap-3 rounded-[6px] border border-chili bg-chili/15 p-4 text-sm"
                    : "flex flex-col gap-3 rounded-[6px] bg-spice p-4 text-sm"
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-base uppercase">{charge.buyerName}</p>
                    <p className="mt-1 text-[12px] opacity-70">
                      {charge.description ?? charge.planName ?? "Cobrança"}
                      {charge.installments > 1 ? ` · ${charge.installments}x` : ""} ·{" "}
                      {methodLabel[charge.method] ?? charge.method} ·{" "}
                      {paid ? `pago em ${formatDate(charge.paidAt)}` : `vence ${formatDate(charge.dueDate)}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-display text-lg">{formatCentsToBRL(charge.amountCents)}</span>
                    <span
                      className={
                        overdue
                          ? "rounded-full bg-chili px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white"
                          : "rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-85"
                      }
                    >
                      {overdue ? "inadimplente" : statusLabel[charge.status] ?? charge.status}
                    </span>
                    {charge.chargebackStatus ? (
                      <span
                        className="rounded-full bg-chili px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-white"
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
                    className="rounded-full border border-cardamom px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10"
                  >
                    Ver cobrança
                  </a>

                  {open ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void markPaid(charge)}
                        className="rounded-full bg-gold px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-clove disabled:opacity-50"
                      >
                        Marcar recebido
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void cancel(charge)}
                        className="rounded-full border border-cardamom px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] disabled:opacity-50"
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
                      className="rounded-full border border-chili px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] text-[#ffb3c9] disabled:opacity-50"
                    >
                      Estornar
                    </button>
                  ) : null}

                  {charge.refunds.length > 0 ? (
                    <span className="text-[11px] opacity-70">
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
          className="fixed inset-0 z-50 grid place-items-center bg-clove/90 p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-title"
        >
          <div className="flex w-full max-w-[480px] flex-col gap-4 rounded-[14px] border border-cardamom bg-clove p-6">
            <h2 id="refund-title" className="font-display text-2xl uppercase leading-tight">
              Estornar cobrança
            </h2>

            <div className="flex flex-col gap-1.5 text-sm">
              <p className="opacity-80">
                Pago em {formatDate(refundTarget.charge.paidAt)} ·{" "}
                {refundTarget.preview.daysSincePaid} dia(s)
              </p>
              <p className="opacity-80">
                Valor pago: {formatCentsToBRL(refundTarget.charge.amountCents)}
              </p>
              <p className="opacity-80">
                Retenção ({refundTarget.preview.retentionPercent}%):{" "}
                {formatCentsToBRL(refundTarget.preview.retainedCents)}
              </p>
              <p className="font-display text-xl">
                Devolver: {formatCentsToBRL(refundTarget.preview.refundableCents)}
              </p>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                Motivo (10 a 300 caracteres)
              </span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                className="w-full resize-y rounded-[10px] border border-cardamom bg-transparent px-4 py-3 text-sm"
              />
            </label>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded-full border border-cardamom px-4 py-2 text-[11px] uppercase tracking-[0.1em]"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={busy || reason.trim().length < 10}
                onClick={() => void confirmRefund()}
                className="rounded-full bg-gold px-5 py-2 font-display text-[11px] uppercase tracking-[0.1em] text-clove disabled:opacity-50"
              >
                {busy ? "Estornando…" : "Confirmar estorno"}
              </button>
            </div>

            <p className="text-[11px] opacity-60">
              Se o Asaas não confirmar, a cobrança continua como paga.
            </p>
          </div>
        </div>
      ) : null}
    </AreaShell>
  );
}
