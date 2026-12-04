import { useCallback, useEffect, useState } from "react";
import { formatCentsToBRL } from "@destak/shared";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";
import { notifyContentChanged } from "@/lib/public-content";

type Plan = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  priceCents: number;
  maxInstallments: number;
  includes: string[];
  active: boolean;
  order: number;
};

type PriceHistoryEntry = {
  id: string;
  oldPriceCents: number;
  newPriceCents: number;
  createdAt: string;
  changedBy: { name: string } | null;
};

function toReais(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

function toCents(value: string): number {
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

function PlanCard({ plan, onChanged }: { plan: Plan; onChanged: () => void }) {
  const [price, setPrice] = useState(toReais(plan.priceCents));
  const [name, setName] = useState(plan.name);
  const [category, setCategory] = useState(plan.category);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [history, setHistory] = useState<PriceHistoryEntry[] | null>(null);

  async function save() {
    setSaving(true);
    setFeedback(null);

    try {
      await apiFetch(`/admin/plans/${plan.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          category: category.trim(),
          priceCents: toCents(price),
        }),
      });

      setFeedback("Plano salvo. Já reflete no site aberto.");
      onChanged();
      notifyContentChanged();
    } catch (cause) {
      setFeedback(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive() {
    setSaving(true);
    setFeedback(null);

    try {
      await apiFetch(`/admin/plans/${plan.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ active: !plan.active }),
      });
      onChanged();
      notifyContentChanged();
    } catch (cause) {
      setFeedback(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function loadHistory() {
    if (history) {
      setHistory(null);
      return;
    }

    try {
      const data = await apiFetch<PriceHistoryEntry[]>(`/admin/plans/${plan.id}/history`);
      setHistory(data);
    } catch (cause) {
      setFeedback(errorMessage(cause));
    }
  }

  return (
    <article className="flex flex-col gap-4 rounded-[6px] bg-spice p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-80">
          {plan.active ? "ativo" : "inativo"}
        </span>
        <button
          type="button"
          onClick={() => void toggleActive()}
          disabled={saving}
          className="rounded-full border border-gold px-3 py-1.5 text-[11px] uppercase tracking-[0.1em] text-gold hover:bg-gold/10 disabled:opacity-50"
        >
          {plan.active ? "Desativar" : "Ativar"}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Nome</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Categoria</span>
          <input
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
            Valor líquido (R$)
          </span>
          <input
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            inputMode="decimal"
            className="w-32 rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
          />
        </label>

        <div className="text-[11px] opacity-70">
          <p>Atual: {formatCentsToBRL(plan.priceCents)}</p>
          <p>Até {plan.maxInstallments}x · taxas por conta da escola</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-full bg-gold px-4 py-2 font-display text-[11px] uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
        >
          {saving ? "Salvando…" : "Salvar"}
        </button>
        <button
          type="button"
          onClick={() => void loadHistory()}
          className="rounded-full border border-cardamom px-4 py-2 text-[11px] uppercase tracking-[0.1em] opacity-85 hover:bg-gold/10"
        >
          {history ? "Ocultar histórico" : "Histórico"}
        </button>
      </div>

      {feedback ? <p className="text-xs opacity-85">{feedback}</p> : null}

      {history ? (
        history.length === 0 ? (
          <p className="text-xs opacity-70">Nenhuma alteração de valor registrada.</p>
        ) : (
          <ul className="flex flex-col gap-1.5 border-t border-dotted border-gold/25 pt-3 text-xs">
            {history.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-2 opacity-85">
                <span>
                  {formatCentsToBRL(entry.oldPriceCents)} →{" "}
                  <strong>{formatCentsToBRL(entry.newPriceCents)}</strong>
                </span>
                <span className="opacity-70">
                  {new Date(entry.createdAt).toLocaleString("pt-BR")} ·{" "}
                  {entry.changedBy?.name ?? "sistema"}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </article>
  );
}

export function AdminPlans() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Plan[]>("/admin/plans");
      setPlans(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createPlan(form: FormData) {
    setCreating(true);
    setError(null);

    const name = String(form.get("name") ?? "").trim();
    const category = String(form.get("category") ?? "").trim();
    const priceCents = toCents(String(form.get("price") ?? ""));
    const includes = String(form.get("includes") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    // validacao local antes de chamar a API (categoria pode ser "A" ou "B")
    if (name.length < 3) {
      setError("O nome precisa ter pelo menos 3 caracteres");
      setCreating(false);
      return;
    }
    if (!category) {
      setError("Informe a categoria (ex.: A, B, AB)");
      setCreating(false);
      return;
    }
    if (!priceCents || priceCents < 1) {
      setError("Informe um valor maior que zero");
      setCreating(false);
      return;
    }

    try {
      await apiFetch("/admin/plans", {
        method: "POST",
        body: JSON.stringify({
          name,
          category,
          priceCents,
          maxInstallments: Number(form.get("installments") ?? 1),
          includes,
        }),
      });

      await load();
      notifyContentChanged();
      setCreating(false);
    } catch (cause) {
      setError(errorMessage(cause));
      setCreating(false);
    }
  }

  return (
    <AreaShell
      title="Planos e valores"
      subtitle="O valor cadastrado é o líquido que a autoescola recebe. Alterar aqui não muda matrícula nem cobrança já criada."
    >
      {error ? (
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      {plans === null ? (
        <p className="text-sm opacity-70">Carregando planos…</p>
      ) : plans.length === 0 ? (
        <p className="text-sm opacity-70">
          Nenhum plano cadastrado. A landing mostra “planos em atualização” enquanto isso.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} onChanged={() => void load()} />
          ))}
        </div>
      )}

      <section className="flex flex-col gap-4 border-t border-dotted border-gold/40 pt-8">
        <h2 className="font-display text-2xl uppercase">Novo plano</h2>

        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void createPlan(new FormData(event.currentTarget));
            event.currentTarget.reset();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Nome</span>
            <input
              name="name"
              required
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Categoria</span>
            <input
              name="category"
              required
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Valor líquido (R$)
            </span>
            <input
              name="price"
              required
              inputMode="decimal"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Parcelas máximas
            </span>
            <input
              name="installments"
              type="number"
              min={1}
              max={12}
              defaultValue={12}
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Itens inclusos (separados por vírgula)
            </span>
            <input
              name="includes"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
            >
              {creating ? "Criando…" : "Criar plano"}
            </button>
          </div>
        </form>
      </section>
    </AreaShell>
  );
}
