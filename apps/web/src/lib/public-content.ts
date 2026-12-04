import { apiFetch } from "./api";
import type {
  ApiPlan,
  LandingContentPayload,
  PhotoContent,
  TestimonialContent,
} from "../content/landing";

/** Evento disparado quando o admin publica conteudo novo. */
export const CONTENT_CHANGED_EVENT = "destak:content-changed";

type CarouselsPayload = { testimonials: TestimonialContent[]; photos: PhotoContent[] };

/**
 * Busca o conteudo publico publicado. Se qualquer endpoint falhar, devolve
 * null (stale): o cliente mantem o conteudo atual em vez de mostrar erro.
 */
export async function loadPublicContent(): Promise<LandingContentPayload | null> {
  try {
    const [text, plans, carousels, settings] = await Promise.all([
      apiFetch<Record<string, string>>("/public/content"),
      apiFetch<ApiPlan[]>("/public/plans"),
      apiFetch<CarouselsPayload>("/public/carousels"),
      apiFetch<Record<string, string | null>>("/public/settings"),
    ]);

    return { text, plans, carousels, settings };
  } catch {
    return null;
  }
}

/** Avisa o site inteiro que ha conteudo novo publicado. */
export function notifyContentChanged(): void {
  window.dispatchEvent(new CustomEvent(CONTENT_CHANGED_EVENT));
}
