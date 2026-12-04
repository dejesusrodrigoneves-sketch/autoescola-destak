import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { FirstAccess } from "./FirstAccess";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <FirstAccess />
    </MemoryRouter>,
  );
}

describe("Primeiro acesso", () => {
  it("mostra os dois campos de senha quando o token existe", () => {
    renderAt("/primeiro-acesso?token=abc123");

    expect(screen.getByRole("heading", { name: /definir senha/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirmar senha")).toBeInTheDocument();
  });

  it("avisa quando falta o token no link", () => {
    renderAt("/primeiro-acesso");

    expect(screen.getByRole("alert")).toHaveTextContent(/link inválido/i);
  });

  it("rejeita senha sem numero", async () => {
    const user = userEvent.setup();
    renderAt("/primeiro-acesso?token=abc123");

    await user.type(screen.getByLabelText("Senha"), "somenteletras");
    await user.type(screen.getByLabelText("Confirmar senha"), "somenteletras");
    await user.click(screen.getByRole("button", { name: /salvar senha/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/uma letra e um número/i);
  });

  it("rejeita confirmacao diferente", async () => {
    const user = userEvent.setup();
    renderAt("/primeiro-acesso?token=abc123");

    await user.type(screen.getByLabelText("Senha"), "senha1234");
    await user.type(screen.getByLabelText("Confirmar senha"), "senha4321");
    await user.click(screen.getByRole("button", { name: /salvar senha/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/não são iguais/i);
  });

  it("alterna a visibilidade de cada campo pelo olho", async () => {
    const user = userEvent.setup();
    renderAt("/primeiro-acesso?token=abc123");

    const password = screen.getByLabelText("Senha");
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: /mostrar senha/i }));
    expect(password).toHaveAttribute("type", "text");
  });
});
