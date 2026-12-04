import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "./App";
import { applyContent, seo, type LandingContentPayload } from "./content/landing";

/** Escapa texto para uso seguro em atributo e conteudo de tag. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type RenderResult = {
  html: string;
  head: string;
};

/**
 * Renderiza uma rota publica para HTML estatico no build.
 * Usa MemoryRouter: nao depende de DOM nem de historico do navegador.
 */
export function render(
  url: string,
  siteUrl = "https://exemplo.invalid",
  content: LandingContentPayload | null = null,
): RenderResult {
  // Conteudo da API aplicado antes do render: o HTML sai com o texto publicado.
  applyContent(content);

  const html = renderToString(
    <MemoryRouter initialEntries={[url]}>
      <AppRoutes />
    </MemoryRouter>,
  );

  const meta = seo[url] ?? seo["/404"];
  const title = escapeHtml(meta?.title ?? "Autoescola Destak");
  const description = escapeHtml(meta?.description ?? "");
  const canonical = `${siteUrl.replace(/\/$/, "")}${url}`;

  const head = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
  ].join("\n    ");

  return { html, head };
}
