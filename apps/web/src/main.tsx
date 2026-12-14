import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "./styles/theme.css";
import { initTheme } from "./lib/theme";
import { AppRoutes } from "./App";
import { applyContent, type LandingContentPayload } from "./content/landing";
import { prerenderedRoutes } from "./content/routes";

declare global {
  interface Window {
    /** Conteudo publicado, injetado pelo prerender no build. */
    __DESTAK_CONTENT__?: LandingContentPayload;
  }
}

// Tema antes do primeiro render: evita flash light→dark na hidratacao.
initTheme();

// Precisa acontecer antes do primeiro render, para os componentes ja lerem o
// conteudo publicado (e o HTML hidratar sem divergencia).
applyContent(window.__DESTAK_CONTENT__ ?? null);

const container = document.getElementById("root");

if (!container) {
  throw new Error("Elemento #root nao encontrado");
}

const tree = (
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </StrictMode>
);

// So hidrata nas rotas que foram pre-renderizadas no build. Nas rotas privadas
// (/entrar, /aluno, /admin, /instrutor) o HTML servido e o da landing, entao
// montar do zero evita erro de hidratacao.
const prerendered = new Set<string>(prerenderedRoutes);
const shouldHydrate = prerendered.has(window.location.pathname) && container.hasChildNodes();

if (shouldHydrate) {
  hydrateRoot(container, tree);
} else {
  createRoot(container).render(tree);
}
