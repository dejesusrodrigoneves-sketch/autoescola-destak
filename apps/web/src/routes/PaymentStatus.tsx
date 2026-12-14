import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatCentsToBRL } from "@destak/shared";
import { ApiError, apiFetch } from "@/lib/api";

type Charge = {
  publicToken: string;
  status: string;
  method: string;
  amountCents: number;
  dueDate: string | null;
  paidAt: string | null;
  invoiceUrl: string | null;
  pixPayload: string | null;
  buyerName: string;
  planName: string | null;
  planCategory: string | null;
  description: string | null;
};

const statusLabel: Record<string, string> = {
  PENDING: "aguardando pagamento",
  PAID: "pagamento confirmado",
  OVERDUE: "vencido",
  CANCELED: "cancelado",
  REFUNDED: "estornado",
  PARTIALLY_REFUNDED: "estorno parcial",
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
}

export function PaymentStatus() {
  const { token } = useParams<{ token: string }>();
  const [charge, setCharge] = useState<Charge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;

    try {
      const data = await apiFetch<Charge>(`/public/charges/${token}`);
      setCharge(data);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Não foi possível carregar a cobrança.",
      );
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Enquanto pendente, consulta a cada 5 s. Para no status final.
  useEffect(() => {
    if (!charge || charge.status !== "PENDING") return;

    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [charge, load]);

  async function copyPix() {
    if (!charge?.pixPayload) return;

    try {
      await navigator.clipboard.writeText(charge.pixPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  }

  if (error) {
    return (
      <section className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-5 py-20">
        <h1 className="font-display text-[28px] font-medium tracking-[-0.02em]">Cobrança não encontrada</h1>
        <p role="alert" className="text-sm text-driftwood">
          {error}
        </p>
        <Link to="/" className="w-fit rounded-[4px] border border-stone px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-ash">
          Voltar ao site
        </Link>
      </section>
    );
  }

  if (!charge) {
    return (
      <section className="mx-auto w-full max-w-[720px] px-5 py-20">
        <p className="text-sm text-driftwood">Carregando cobrança…</p>
      </section>
    );
  }

  const paid = charge.status === "PAID";

  return (
    <section className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-5 py-16">
      <header className="flex flex-col gap-2">
        <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">Pagamento</p>
        <h1 className="font-display text-[clamp(28px,5vw,40px)] leading-[1.1] tracking-[-0.03em]">
          {paid ? "Pagamento confirmado" : statusLabel[charge.status] ?? charge.status}
        </h1>
      </header>

      <div className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-6 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-driftwood">
            {charge.description ?? charge.planName ?? "Cobrança"}{" "}
            {charge.planCategory ? `· ${charge.planCategory}` : ""}
          </span>
          <span className="font-display text-[24px] font-medium tracking-[-0.02em]">{formatCentsToBRL(charge.amountCents)}</span>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[12px] text-ash">
          <span>Comprador: {charge.buyerName}</span>
          <span>Método: {charge.method === "PIX" ? "Pix" : "Boleto"}</span>
          {paid ? <span>Pago em {formatDate(charge.paidAt)}</span> : <span>Vence em {formatDate(charge.dueDate)}</span>}
        </div>
      </div>

      {paid ? (
        <div className="rounded-[4px] border border-forest/30 bg-forest/10 p-6">
          <p className="font-display text-lg font-medium tracking-[-0.01em] text-forest">Recebemos seu pagamento</p>
          <p className="mt-2 text-sm leading-relaxed text-driftwood">
            A autoescola já foi avisada e vai liberar seu acesso. Guarde este link para consultar
            depois.
          </p>
        </div>
      ) : charge.status === "PENDING" ? (
        <div className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-6">
          {charge.method === "PIX" ? (
            <>
              <p className="text-sm text-driftwood">
                Copie o código abaixo e pague no aplicativo do seu banco:
              </p>
              <textarea
                readOnly
                value={charge.pixPayload ?? "Código Pix indisponível — use o link do Asaas."}
                rows={4}
                aria-label="Código Pix"
                className="w-full resize-y rounded-[4px] border border-stone bg-parchment px-4 py-3 font-mono text-xs leading-relaxed text-ink"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyPix()}
                  disabled={!charge.pixPayload}
                  className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 text-xs font-medium text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-50"
                >
                  {copied ? "Copiado" : "Copiar código Pix"}
                </button>
              </div>
            </>
          ) : charge.method === "CREDIT_CARD" ? (
            <>
              <p className="text-sm text-driftwood">
                Você paga o cartão na página segura do Asaas — nenhum dado de cartão passa por
                este site.
              </p>
            </>
          ) : (
            <p className="text-sm text-driftwood">
              Abra o boleto para pagar ou copiar a linha digitável.
            </p>
          )}

          {charge.invoiceUrl ? (
            <a
              href={charge.invoiceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="w-fit rounded-[4px] border border-ink bg-ink px-5 py-2.5 text-xs font-medium text-parchment transition-colors hover:border-driftwood hover:bg-driftwood"
            >
              {charge.method === "CREDIT_CARD" ? "Pagar com cartão no Asaas" : "Abrir no Asaas"}
            </a>
          ) : null}

          <p className="text-[11px] text-mist">
            Esta página confere o pagamento automaticamente. Pode deixá-la aberta.
          </p>
        </div>
      ) : (
        <div className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-6">
          <p className="text-sm leading-relaxed text-crimson">
            Esta cobrança não está mais ativa. Fale com a autoescola para gerar uma nova.
          </p>
        </div>
      )}

      <Link to="/" className="w-fit text-sm underline underline-offset-4 text-driftwood">
        Voltar ao site
      </Link>
    </section>
  );
}
