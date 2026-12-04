import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "@/lib/auth";
import { Login } from "./Login";

function renderLogin() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <Login />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("Tela de login", () => {
  it("mostra o titulo e os dois campos", () => {
    renderLogin();

    expect(screen.getByRole("heading", { name: /entrar/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Usuário")).toBeInTheDocument();
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
  });

  it("comeca com a senha oculta e alterna pelo olho", async () => {
    const user = userEvent.setup();
    renderLogin();

    const password = screen.getByLabelText("Senha");
    expect(password).toHaveAttribute("type", "password");

    const eye = screen.getByRole("button", { name: /mostrar senha/i });
    await user.click(eye);

    expect(password).toHaveAttribute("type", "text");
    expect(eye).toHaveAttribute("aria-pressed", "true");

    await user.click(eye);
    expect(password).toHaveAttribute("type", "password");
  });

  it("avisa quando os campos estao vazios", async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/preencha usuário e senha/i);
  });

  it("explica que a senha e redefinida pela autoescola", () => {
    renderLogin();

    expect(screen.getByText(/fale com a autoescola/i)).toBeInTheDocument();
  });
});
