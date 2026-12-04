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
    <article className="flex flex-col gap-2 rounded-[6px] bg-spice p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <code className="text-[11px] opacity-75">{block.key}</code>
        <span className="text-[10px] uppercase tracking-[0.1em] opacity-60">
          {block.required ? "obrigatório · " : ""}
          {remaining} restantes
        </span>
      </div>

      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        rows={value.length > 120 ? 4 : 2}
        aria-label={`Texto do bloco ${block.key}`}
        className="w-full resize-y rounded-[10px] border border-cardamom bg-transparent px-4 py-3 text-sm leading-relaxed outline-none focus:border-gold"
      />

      {isMedia ? (
        <label className="flex flex-wrap items-center gap-2 text-[11px]">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4"
            onChange={(event) => void uploadFile(event.target.files?.[0])}
            disabled={uploading}
            className="text-[11px] file:mr-2 file:rounded-full file:border file:border-gold file:bg-transparent file:px-3 file:py-1 file:text-[10px] file:uppercase file:text-gold"
          />
          <span className="opacity-60">
            {uploading ? "Enviando e comprimindo…" : "ou envie o arquivo (comprime antes de salvar)"}
          </span>
        </label>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !changed || remaining < 0}
          className="rounded-full bg-gold px-4 py-1.5 font-display text-[11px] uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-40"
        >
          {saving ? "Salvando…" : "Publicar"}
        </button>

        {remaining < 0 ? (
          <span className="text-[11px] text-[#ff9db8]">Passou do limite</span>
        ) : null}

        {feedback ? <span className="text-[11px] opacity-80">{feedback}</span> : null}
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
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      {blocks === null ? (
        <p className="text-sm opacity-70">Carregando blocos…</p>
      ) : blocks.length === 0 ? (
        <p className="text-sm opacity-70">
          Nenhum bloco no banco. Rode <code>pnpm --filter @destak/api seed</code> para criar os
          blocos padrão.
        </p>
      ) : (
        Object.entries(grouped).map(([section, list]) => (
          <section key={section} className="flex flex-col gap-3">
            <h2 className="font-display text-xl uppercase opacity-90">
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
