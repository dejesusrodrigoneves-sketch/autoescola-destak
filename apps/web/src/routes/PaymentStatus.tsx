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
        <h1 className="font-display text-4xl uppercase">Cobrança não encontrada</h1>
        <p role="alert" className="text-sm opacity-80">
          {error}
        </p>
        <Link to="/" className="w-fit rounded-full border border-gold px-5 py-2.5 text-sm">
          Voltar ao site
        </Link>
      </section>
    );
  }

  if (!charge) {
    return (
      <section className="mx-auto w-full max-w-[720px] px-5 py-20">
        <p className="text-sm opacity-70">Carregando cobrança…</p>
      </section>
    );
  }

  const paid = charge.status === "PAID";

  return (
    <section className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-5 py-16">
      <header className="flex flex-col gap-2">
        <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">Pagamento</p>
        <h1 className="font-display text-[clamp(32px,6vw,56px)] uppercase leading-[0.92]">
          {paid ? "Pagamento confirmado" : statusLabel[charge.status] ?? charge.status}
        </h1>
      </header>

      <div className="flex flex-col gap-3 rounded-[6px] bg-spice p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm opacity-80">
            {charge.description ?? charge.planName ?? "Cobrança"}{" "}
            {charge.planCategory ? `· ${charge.planCategory}` : ""}
          </span>
          <span className="font-display text-2xl">{formatCentsToBRL(charge.amountCents)}</span>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[12px] opacity-70">
          <span>Comprador: {charge.buyerName}</span>
          <span>Método: {charge.method === "PIX" ? "Pix" : "Boleto"}</span>
          {paid ? <span>Pago em {formatDate(charge.paidAt)}</span> : <span>Vence em {formatDate(charge.dueDate)}</span>}
        </div>
      </div>

      {paid ? (
        <div className="rounded-[6px] border border-gold bg-gold/10 p-6">
          <p className="font-display text-xl uppercase">Recebemos seu pagamento</p>
          <p className="mt-2 text-sm leading-relaxed opacity-85">
            A autoescola já foi avisada e vai liberar seu acesso. Guarde este link para consultar
            depois.
          </p>
        </div>
      ) : charge.status === "PENDING" ? (
        <div className="flex flex-col gap-3 rounded-[6px] bg-spice p-6">
          {charge.method === "PIX" ? (
            <>
              <p className="text-sm opacity-85">
                Copie o código abaixo e pague no aplicativo do seu banco:
              </p>
              <textarea
                readOnly
                value={charge.pixPayload ?? "Código Pix indisponível — use o link do Asaas."}
                rows={4}
                aria-label="Código Pix"
                className="w-full resize-y rounded-[10px] border border-cardamom bg-transparent px-4 py-3 text-xs leading-relaxed"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyPix()}
                  disabled={!charge.pixPayload}
                  className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.08em] text-clove disabled:opacity-50"
                >
                  {copied ? "Copiado" : "Copiar código Pix"}
                </button>
              </div>
            </>
          ) : charge.method === "CREDIT_CARD" ? (
            <>
              <p className="text-sm opacity-85">
                Você paga o cartão na página segura do Asaas — nenhum dado de cartão passa por
                este site.
              </p>
            </>
          ) : (
            <p className="text-sm opacity-85">
              Abra o boleto para pagar ou copiar a linha digitável.
            </p>
          )}

          {charge.invoiceUrl ? (
            <a
              href={charge.invoiceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="w-fit rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.08em] text-clove"
            >
              {charge.method === "CREDIT_CARD" ? "Pagar com cartão no Asaas" : "Abrir no Asaas"}
            </a>
          ) : null}

          <p className="text-[11px] opacity-60">
            Esta página confere o pagamento automaticamente. Pode deixá-la aberta.
          </p>
        </div>
      ) : (
        <div className="rounded-[6px] border border-chili/60 bg-chili/10 p-6">
          <p className="text-sm leading-relaxed">
            Esta cobrança não está mais ativa. Fale com a autoescola para gerar uma nova.
          </p>
        </div>
      )}

      <Link to="/" className="w-fit text-sm underline underline-offset-4 opacity-80">
        Voltar ao site
      </Link>
    </section>
  );
}
