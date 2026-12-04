import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";
import { notifyContentChanged } from "@/lib/public-content";

type CarouselItem = {
  id: string;
  carousel: "TESTIMONIALS" | "APPROVED_PHOTOS";
  mediaType: "FOTO" | "VIDEO";
  studentName: string | null;
  category: string | null;
  text: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  consentImage: boolean;
  published: boolean;
  order: number;
};

type UploadResult = { url: string; path: string; contentType: string; size: number };

const carouselLabel: Record<string, string> = {
  TESTIMONIALS: "Depoimentos",
  APPROVED_PHOTOS: "Fotos e vídeos de aprovados",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

export function AdminProof() {
  const [items, setItems] = useState<CarouselItem[] | null>(null);
  const [carousel, setCarousel] = useState<"TESTIMONIALS" | "APPROVED_PHOTOS">("TESTIMONIALS");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<CarouselItem[]>("/admin/carousels");
      setItems(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleUpload(event: FormEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);
    setFeedback(null);

    try {
      const form = new FormData();
      form.append("file", file);

      const result = await apiFetch<UploadResult>("/admin/media", {
        method: "POST",
        body: form,
      });

      setUploadedUrl(result.url);
      setFeedback(`Arquivo enviado: ${result.contentType}, ${(result.size / 1024 / 1024).toFixed(1)} MB`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setUploading(false);
      input.value = "";
    }
  }

  async function createItem(form: FormData) {
    setBusy(true);
    setError(null);
    setFeedback(null);

    try {
      await apiFetch("/admin/carousels", {
        method: "POST",
        body: JSON.stringify({
          carousel,
          mediaType: uploadedUrl
            ? String(form.get("mediaType") ?? "FOTO")
            : "FOTO",
          studentName: String(form.get("studentName") ?? "") || undefined,
          category: String(form.get("category") ?? "") || undefined,
          text: String(form.get("text") ?? "") || undefined,
          imageUrl: uploadedUrl ?? undefined,
          imageAlt: String(form.get("imageAlt") ?? "") || undefined,
          consentImage: form.get("consentImage") === "on",
          published: form.get("published") === "on",
          order: Number(form.get("order") ?? 0),
        }),
      });

      setUploadedUrl(null);
      setFeedback("Item criado. Já reflete no site aberto.");
      await load();
      notifyContentChanged();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function togglePublished(item: CarouselItem) {
    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/carousels/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ published: !item.published }),
      });
      await load();
      notifyContentChanged();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: CarouselItem) {
    if (!window.confirm("Remover este item do carrossel?")) return;

    setBusy(true);
    setError(null);

    try {
      await apiFetch(`/admin/carousels/${item.id}`, { method: "DELETE" });
      await load();
      notifyContentChanged();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const filtered = (items ?? []).filter((item) => item.carousel === carousel);

  return (
    <AreaShell
      title="Prova social"
      subtitle="Fotos, vídeos e depoimentos que aparecem na landing. Publicar com mídia exige autorização de uso de imagem marcada."
    >
      {error ? (
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Carrossel">
        {(["TESTIMONIALS", "APPROVED_PHOTOS"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={carousel === kind}
            onClick={() => setCarousel(kind)}
            className={
              carousel === kind
                ? "rounded-full bg-gold px-4 py-2 font-display text-[12px] uppercase tracking-[0.1em] text-clove"
                : "rounded-full border border-cardamom px-4 py-2 font-display text-[12px] uppercase tracking-[0.1em] hover:bg-gold/10"
            }
          >
            {carouselLabel[kind]}
          </button>
        ))}
      </div>

      <section className="flex flex-col gap-4 rounded-[6px] bg-spice p-5">
        <h2 className="font-display text-xl uppercase">Novo item</h2>

        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
            Arquivo de foto ou vídeo
          </span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4"
            onChange={(event) => void handleUpload(event)}
            disabled={uploading}
            className="text-sm file:mr-3 file:rounded-full file:border file:border-gold file:bg-transparent file:px-3 file:py-1.5 file:text-xs file:uppercase file:text-gold"
          />
          <span className="text-[11px] opacity-60">
            JPEG/PNG/WebP até 5 MB · MP4 até 50 MB. O tipo é validado pelo conteúdo, não pela
            extensão.
          </span>
          {uploading ? <span className="text-[11px] opacity-70">Enviando…</span> : null}
          {uploadedUrl ? (
            <span className="break-all text-[11px] text-gold">✓ {uploadedUrl}</span>
          ) : null}
        </label>

        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void createItem(new FormData(form));
            form.reset();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
              Nome do aluno
            </span>
            <input
              name="studentName"
              maxLength={60}
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">Categoria</span>
            <input
              name="category"
              maxLength={40}
              placeholder="B"
              className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
            />
          </label>

          {carousel === "TESTIMONIALS" ? (
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                Depoimento
              </span>
              <textarea
                name="text"
                maxLength={400}
                rows={3}
                className="w-full resize-y rounded-[10px] border border-cardamom bg-transparent px-4 py-3 text-sm outline-none focus:border-gold"
              />
            </label>
          ) : null}

          {uploadedUrl ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                  Tipo da mídia
                </span>
                <select
                  name="mediaType"
                  defaultValue="FOTO"
                  className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
                >
                  <option value="FOTO">Foto</option>
                  <option value="VIDEO">Vídeo</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                  Texto alternativo (obrigatório para foto publicada)
                </span>
                <input
                  name="imageAlt"
                  maxLength={200}
                  className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
                />
              </label>
            </>
          ) : null}

          <div className="flex flex-col gap-2 sm:col-span-2">
            <label className="flex items-center gap-2 text-[12px]">
              <input type="checkbox" name="consentImage" className="h-4 w-4 accent-[var(--color-gold)]" />
              Tenho autorização de uso de imagem deste aluno registrada
            </label>
            <label className="flex items-center gap-2 text-[12px]">
              <input type="checkbox" name="published" className="h-4 w-4 accent-[var(--color-gold)]" />
              Publicar agora na landing
            </label>
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy || uploading}
              className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-clove disabled:opacity-60"
            >
              {busy ? "Salvando…" : "Criar item"}
            </button>
            {feedback ? (
              <span role="status" className="ml-3 text-[12px] opacity-85">
                {feedback}
              </span>
            ) : null}
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl uppercase">
          Itens de {carouselLabel[carousel]} ({filtered.length})
        </h2>

        {items === null ? (
          <p className="text-sm opacity-70">Carregando…</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm opacity-70">Nenhum item neste carrossel ainda.</p>
        ) : (
          filtered.map((item) => (
            <article
              key={item.id}
              className="flex flex-wrap items-center gap-3 rounded-[6px] bg-spice p-4 text-sm"
            >
              {item.imageUrl ? (
                item.mediaType === "VIDEO" ? (
                  <span className="grid h-12 w-16 place-items-center rounded-[6px] bg-clove text-[10px] uppercase">
                    ▶ vídeo
                  </span>
                ) : (
                  <img
                    src={item.imageUrl}
                    alt={item.imageAlt ?? ""}
                    width={48}
                    height={48}
                    loading="lazy"
                    className="h-12 w-12 rounded-[6px] object-cover"
                  />
                )
              ) : null}

              <div className="min-w-0 flex-1">
                <p className="font-display text-sm uppercase">
                  {item.studentName ?? "—"} {item.category ? `· ${item.category}` : ""}
                </p>
                <p className="truncate text-[12px] opacity-70">
                  {item.text ?? item.imageAlt ?? item.imageUrl ?? ""}
                </p>
              </div>

              <span
                className={
                  item.published
                    ? "rounded-full bg-gold px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-clove"
                    : "rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-80"
                }
              >
                {item.published ? "publicado" : "rascunho"}
              </span>

              {!item.published && item.imageUrl && !item.consentImage ? (
                <span className="text-[11px] text-[#ffb3c9]">
                  falta autorização de imagem para publicar
                </span>
              ) : null}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void togglePublished(item)}
                  className="rounded-full border border-gold px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
                >
                  {item.published ? "Despublicar" : "Publicar"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void removeItem(item)}
                  className="rounded-full border border-cardamom px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] opacity-80 hover:bg-chili/20 disabled:opacity-50"
                >
                  Excluir
                </button>
              </div>
            </article>
          ))
        )}
      </section>
    </AreaShell>
  );
}
