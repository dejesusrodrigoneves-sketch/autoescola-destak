import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";
import { notifyContentChanged } from "@/lib/public-content";

type ContentBlock = {
  id: string;
  key: string;
  section: string;
  type: string;
  value: string;
  maxLength: number;
  required: boolean;
  updatedAt: string;
};

const sectionLabel: Record<string, string> = {
  HEADER: "Cabeçalho",
  HERO: "Topo",
  TRUST: "Faixa de confiança",
  SERVICES: "Serviços",
  HOW: "Como funciona",
  PLANS: "Planos",
  SOCIAL: "Prova social",
  DIFFERENTIALS: "Diferenciais",
  FAQ: "Dúvidas",
  CONTACT: "Contato",
  FINAL: "Chamada final",
  FOOTER: "Rodapé",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

function BlockEditor({ block, onSaved }: { block: ContentBlock; onSaved: () => void }) {
  const [value, setValue] = useState(block.value);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const remaining = block.maxLength - value.length;
  const changed = value !== block.value;

  // Chaves de midia (logo.url, hero.image...) ganham botao de upload com compressao.
  const isMedia = block.key.endsWith(".url") || block.key.endsWith(".image");

  async function save() {
    setSaving(true);
    setFeedback(null);

    try {
      await apiFetch(`/admin/content/${encodeURIComponent(block.key)}`, {
        method: "PATCH",
        body: JSON.stringify({ value }),
      });
      setFeedback("Publicado. Já reflete no site aberto.");
      onSaved();
      notifyContentChanged();
    } catch (cause) {
      setFeedback(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function uploadFile(file: File | undefined) {
    if (!file) return;

    setUploading(true);
    setFeedback(null);

    try {
      const form = new FormData();
      form.append("file", file);

      const result = await apiFetch<{ url: string; size: number; originalSize: number }>(
        "/admin/media",
        { method: "POST", body: form },
      );

      setValue(result.url);
      setFeedback(
        `Imagem enviada e comprimida (${(result.originalSize / 1024).toFixed(0)} KB → ${(result.size / 1024).toFixed(0)} KB). Clique em Publicar para aplicar.`,
      );
    } catch (cause) {
      setFeedback(errorMessage(cause));
    } finally {
      setUploading(false);
    }
  }

  return (
    <article className="flex flex-col gap-2 rounded-[4px] border border-stone bg-bone p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <code className="text-[11px] text-mist">{block.key}</code>
        <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
          {block.required ? "obrigatório · " : ""}
          {remaining} restantes
        </span>
      </div>

      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        rows={value.length > 120 ? 4 : 2}
        aria-label={`Texto do bloco ${block.key}`}
        className="w-full resize-y rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm leading-relaxed text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
      />

      {isMedia ? (
        <label className="flex flex-wrap items-center gap-2 text-[11px]">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4"
            onChange={(event) => void uploadFile(event.target.files?.[0])}
            disabled={uploading}
            className="text-[11px] text-driftwood file:mr-2 file:rounded-[4px] file:border file:border-stone file:bg-linen file:px-3 file:py-1 file:font-mono file:text-[10px] file:uppercase file:text-ink"
          />
          <span className="text-mist">
            {uploading ? "Enviando e comprimindo…" : "ou envie o arquivo (comprime antes de salvar)"}
          </span>
        </label>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !changed || remaining < 0}
          className="rounded-[4px] border border-ink bg-ink px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-40"
        >
          {saving ? "Salvando…" : "Publicar"}
        </button>

        {remaining < 0 ? (
          <span className="text-[11px] text-crimson">Passou do limite</span>
        ) : null}

        {feedback ? <span className="text-[11px] text-driftwood">{feedback}</span> : null}
      </div>
    </article>
  );
}

export function AdminContent() {
  const [blocks, setBlocks] = useState<ContentBlock[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<ContentBlock[]>("/admin/content");
      setBlocks(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = (blocks ?? []).reduce<Record<string, ContentBlock[]>>((acc, block) => {
    const list = acc[block.section] ?? [];
    list.push(block);
    acc[block.section] = list;
    return acc;
  }, {});

  return (
    <AreaShell
      title="Conteúdo do site"
      subtitle="Texto puro, sem HTML. O que você publica aqui entra na landing e no site no próximo build."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      {blocks === null ? (
        <p className="text-sm text-driftwood">Carregando blocos…</p>
      ) : blocks.length === 0 ? (
        <p className="text-sm text-driftwood">
          Nenhum bloco no banco. Rode <code>pnpm --filter @destak/api seed</code> para criar os
          blocos padrão.
        </p>
      ) : (
        Object.entries(grouped).map(([section, list]) => (
          <section key={section} className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
              {sectionLabel[section] ?? section}
            </h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {list.map((block) => (
                <BlockEditor key={block.key} block={block} onSaved={() => void load()} />
              ))}
            </div>
          </section>
        ))
      )}
    </AreaShell>
  );
}
