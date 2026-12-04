import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "./App";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("Landing", () => {
  it("mostra o titulo principal", () => {
    renderAt("/");

    expect(
      screen.getByRole("heading", { level: 1, name: /sua cnh/i }),
    ).toBeInTheDocument();
  });

  it("nao mostra mais faixa de conteudo de exemplo", () => {
    renderAt("/");

    expect(screen.queryByText(/conteúdo de exemplo/i)).not.toBeInTheDocument();
  });

  it("mostra estado vazio de planos quando nao ha planos publicados", () => {
    renderAt("/");

    expect(screen.getAllByText(/em atualização|nenhum plano/i).length).toBeGreaterThan(0);
  });

  it("mostra a secao de planos", () => {
    renderAt("/");

    expect(screen.getByRole("heading", { name: /planos e valores/i })).toBeInTheDocument();
  });

  it("esconde o botao de WhatsApp quando o numero nao esta configurado", () => {
    renderAt("/");

    expect(screen.queryByLabelText(/whatsapp/i)).not.toBeInTheDocument();
  });

  it("mostra o acesso a area de login no cabecalho", () => {
    renderAt("/");

    expect(screen.getAllByRole("link", { name: /área de login|entrar/i }).length).toBeGreaterThan(0);
  });
});

describe("Rotas estaticas", () => {
  it("renderiza a politica de privacidade", () => {
    renderAt("/privacidade");

    expect(screen.getByRole("heading", { level: 1, name: /privacidade/i })).toBeInTheDocument();
  });

  it("renderiza a pagina 404", () => {
    renderAt("/rota-inexistente");

    expect(screen.getByText(/404/i)).toBeInTheDocument();
  });
});
