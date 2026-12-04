import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AreaShell } from "./AreaShell";
import { AuthProvider } from "@/lib/auth";

// mocka o auth para devolver um admin
vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    useAuth: () => ({
      user: { id: "u1", name: "Admin Teste", email: "admin@destak.com.br", role: "ADMIN", mustChangePassword: false },
      loading: false,
      login: vi.fn(),
      logout: vi.fn(),
    }),
  };
});

// overview nao e essencial pro menu; falha silenciosa
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    apiFetch: vi.fn(async () => {
      throw new Error("offline");
    }),
  };
});

function renderShell() {
  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <AuthProvider>
        <AreaShell title="Painel" subtitle="teste">
          <p>conteudo da pagina</p>
        </AreaShell>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("AreaShell — sidebar do admin", () => {
  it("mostra os grupos do menu para o admin", () => {
    renderShell();

    const desktop = screen.getByLabelText("Menu do painel (desktop)");
    expect(within(desktop).getByText("Site público")).toBeInTheDocument();
    expect(within(desktop).getByRole("link", { name: /alunos/i })).toBeInTheDocument();
    expect(within(desktop).getByText("Operação")).toBeInTheDocument();
    expect(within(desktop).getByRole("link", { name: /avisos/i })).toBeInTheDocument();
  });

  it("recolhe e expande a sidebar pelo botao hambúrguer", () => {
    renderShell();

    const desktop = screen.getByLabelText("Menu do painel (desktop)");
    const btn = within(desktop).getByRole("button", { name: /recolher menu/i });
    fireEvent.click(btn);
    expect(within(desktop).getByRole("button", { name: /expandir menu/i })).toBeInTheDocument();
    expect(desktop.className).toContain("w-[72px]");

    fireEvent.click(within(desktop).getByRole("button", { name: /expandir menu/i }));
    expect(within(desktop).getByRole("button", { name: /recolher menu/i })).toBeInTheDocument();
    expect(desktop.className).toContain("w-[248px]");
  });

  it("abre e fecha a gaveta mobile", () => {
    renderShell();

    fireEvent.click(screen.getByRole("button", { name: /abrir menu/i }));
    const drawer = screen.getByLabelText("Menu do painel");
    expect(drawer.className).toContain("translate-x-0");

    fireEvent.click(within(drawer).getByRole("button", { name: /fechar menu/i }));
    expect(drawer.className).toContain("-translate-x-full");
  });
});
