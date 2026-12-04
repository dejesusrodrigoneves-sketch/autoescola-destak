import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";
import { notifyContentChanged } from "@/lib/public-content";

type SettingRow = { key: string; value: unknown; updatedAt: string };

const fieldLabel: Record<string, string> = {
  "contact.whatsapp": "WhatsApp (botão flutuante do site)",
  "contact.phone": "Telefone de atendimento",
  "contact.email": "E-mail de contato",
  "contact.addressLine1": "Endereço",
  "contact.addressLine2": "Complemento",
  "contact.hours": "Horário de atendimento",
  "social.instagram": "Instagram (URL)",
  "institution.legalName": "Razão social",
  "institution.cnpj": "CNPJ",
  "institution.accreditation": "Credenciamento no DETRAN",
  "legal.dpoEmail": "E-mail do encarregado de dados (DPO) — aparece na política de privacidade",
  "legal.foroCity": "Comarca do foro (termos de uso)",
  "school.whatsapp": "WhatsApp que recebe os avisos da escola",
  "school.whatsappTemplate": "Mensagem de pagamento confirmado",
  "notify.lesson_scheduled": "Mensagem de aula agendada",
  "notify.lesson_canceled": "Mensagem de aula cancelada",
  "seo.title": "Título do site (aba do navegador)",
  "seo.description": "Descrição do site (busca e WhatsApp)",
};

const fieldHint: Record<string, string> = {
  "school.whatsappTemplate":
    "Variáveis: {{nome}} {{plano}} {{valor}} {{forma}} {{protocolo}}",
  "notify.lesson_scheduled": "Variáveis: {{aluno}} {{data}} {{hora}} {{instrutor}}",
  "notify.lesson_canceled":
    "Variáveis: {{aluno}} {{data}} {{hora}} {{instrutor}} {{motivo}}",
  "school.whatsapp": "Somente dígitos, com código do país (ex.: 5511999999999)",
  "legal.dpoEmail": "É o contato público exigido pela LGPD (art. 41). Ex.: privacidade@suaescola.com.br",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível salvar. Tente de novo.";
}

export function AdminSettings() {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);

    try {
      const data = await apiFetch<SettingRow[]>("/admin/settings");

      const initial: Record<string, string> = {};
      for (const row of data) {
        initial[row.key] = typeof row.value === "string" ? row.value : "";
      }
      setDraft(initial);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);

    try {
      await apiFetch("/admin/settings", {
        method: "PATCH",
        body: JSON.stringify(draft),
      });
      setSaved(true);
      await load();
      notifyContentChanged();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  const keys = Object.keys(fieldLabel);

  return (
    <AreaShell
      title="Contato e WhatsApp"
      subtitle="Tudo que aparece no rodapé, no botão flutuante e nos avisos automáticos. Vazio = não aparece no site."
    >
      {error ? (
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm opacity-70">Carregando…</p>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-4">
          {keys.map((key) => {
            const isLong = key.includes("Template") || key.endsWith("_scheduled") || key.endsWith("_canceled") || key === "seo.description";

            return (
              <div key={key} className="flex flex-col gap-1.5 rounded-[6px] bg-spice p-4">
                <label htmlFor={`setting-${key}`} className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-75">
                  {fieldLabel[key] ?? key}
                </label>

                {isLong ? (
                  <textarea
                    id={`setting-${key}`}
                    rows={2}
                    value={draft[key] ?? ""}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, [key]: event.target.value }))
                    }
                    className="w-full resize-y rounded-[10px] border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
                  />
                ) : (
                  <input
                    id={`setting-${key}`}
                    value={draft[key] ?? ""}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, [key]: event.target.value }))
                    }
                    className="w-full rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
                  />
                )}

                {fieldHint[key] ? <p className="text-[11px] opacity-60">{fieldHint[key]}</p> : null}
              </div>
            );
          })}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-gold px-6 py-3 font-display text-sm uppercase tracking-[0.06em] text-clove hover:bg-gold/90 disabled:opacity-60"
            >
              {saving ? "Salvando…" : "Salvar tudo"}
            </button>
            {saved ? <span role="status" className="text-xs opacity-85">✓ salvo</span> : null}
          </div>
        </form>
      )}
    </AreaShell>
  );
}
