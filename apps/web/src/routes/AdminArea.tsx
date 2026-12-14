import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatCentsToBRL } from "@destak/shared";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Overview = {
  studentsTotal: number;
  studentsEnrolled: number;
  studentsAwaitingAccess: number;
  overdueCents: number;
  overdueCount: number;
  openChargesCount: number;
  lessonsToday: number;
  failedNotifications: number;
  pending: string[];
};

const pendingLabel: Record<string, { text: string; href: string }> = {
  WHATSAPP_ESCOLA_NAO_CONFIGURADO: {
    text: "WhatsApp da escola não configurado — avisos de pagamento não chegam",
    href: "/admin/configuracoes",
  },
  NENHUM_PLANO_ATIVO: {
    text: "Nenhum plano ativo — o site mostra a seção de planos vazia",
    href: "/admin/planos",
  },
  CONTEUDO_SITE_PENDENTE: {
    text: "Faltam logo e/ou foto do topo — envie em Site → Textos da página (Q-17)",
    href: "/admin/conteudo",
  },
  COBRANCAS_VENCIDAS: {
    text: "Há cobranças vencidas (inadimplência)",
    href: "/admin/cobrancas",
  },
  ALUNOS_AGUARDANDO_ACESSO: {
    text: "Alunos aguardando o primeiro acesso",
    href: "/admin/alunos",
  },
  NOTIFICACOES_FALHARAM: {
    text: "Envios de WhatsApp falharam — confira a conexão",
    href: "/admin/notificacoes",
  },
};

export function AdminArea() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Overview>("/admin/overview");
      setOverview(data);
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Não foi possível carregar o painel.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AreaShell
      title="Início"
      subtitle="Resumo do dia. Cada cartão leva direto para a tela certa."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      {overview === null ? (
        <p className="text-sm text-driftwood">Carregando…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/admin/alunos"
              className="rounded-[4px] border border-stone bg-bone p-5 transition-colors hover:bg-linen"
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                Alunos matriculados
              </p>
              <p className="mt-1 font-display text-[28px] font-medium leading-none tracking-[-0.02em]">{overview.studentsEnrolled}</p>
              <p className="mt-1 text-[11px] text-mist">
                de {overview.studentsTotal} cadastrados · {overview.studentsAwaitingAccess}{" "}
                aguardando acesso
              </p>
            </Link>

            <Link
              to="/admin/cobrancas"
              className={
                overview.overdueCount > 0
                  ? "rounded-[4px] border border-crimson/50 bg-crimson/10 p-5 transition-colors hover:bg-crimson/20"
                  : "rounded-[4px] border border-stone bg-bone p-5 transition-colors hover:bg-linen"
              }
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Inadimplência</p>
              <p className="mt-1 font-display text-[28px] font-medium leading-none tracking-[-0.02em]">
                {formatCentsToBRL(overview.overdueCents)}
              </p>
              <p className="mt-1 text-[11px] text-mist">
                {overview.overdueCount} cobrança(s) vencida(s) · {overview.openChargesCount} em
                aberto
              </p>
            </Link>

            <Link to="/admin/aulas" className="rounded-[4px] border border-stone bg-bone p-5 transition-colors hover:bg-linen">
              <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Aulas hoje</p>
              <p className="mt-1 font-display text-[28px] font-medium leading-none tracking-[-0.02em]">{overview.lessonsToday}</p>
              <p className="mt-1 text-[11px] text-mist">na agenda</p>
            </Link>

            <Link
              to="/admin/notificacoes"
              className={
                overview.failedNotifications > 0
                  ? "rounded-[4px] border border-crimson/50 bg-crimson/10 p-5 transition-colors hover:bg-crimson/20"
                  : "rounded-[4px] border border-stone bg-bone p-5 transition-colors hover:bg-linen"
              }
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                Avisos falhados
              </p>
              <p className="mt-1 font-display text-[28px] font-medium leading-none tracking-[-0.02em]">
                {overview.failedNotifications}
              </p>
              <p className="mt-1 text-[11px] text-mist">envios de WhatsApp com erro</p>
            </Link>
          </div>

          <section className="flex flex-col gap-2">
            <h2 className="font-display text-lg font-medium tracking-[-0.01em]">Pendências</h2>

            {overview.pending.length === 0 ? (
              <p className="text-sm text-driftwood">Nada pendente no momento.</p>
            ) : (
              overview.pending.map((key) => {
                const item = pendingLabel[key] ?? { text: key, href: "/admin" };

                return (
                  <div
                    key={key}
                    className="flex flex-wrap items-center gap-3 rounded-[4px] border border-stone bg-bone p-4 text-sm"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 flex-none rounded-full bg-crimson"
                    />
                    <span>{item.text}</span>
                    <Link
                      to={item.href}
                      className="ml-auto text-[11px] underline underline-offset-4"
                    >
                      Resolver
                    </Link>
                  </div>
                );
              })
            )}
          </section>
        </>
      )}
    </AreaShell>
  );
}
