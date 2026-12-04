import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ChangePassword } from "./ChangePassword";
import { apiFetch } from "@/lib/api";

const logoutMock = vi.fn(async () => undefined);

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    useAuth: () => ({
      user: {
        id: "u1",
        name: "Aluno",
        email: "aluno@destak.com.br",
        role: "STUDENT",
        mustChangePassword: true,
      },
      loading: false,
      login: vi.fn(),
      logout: logoutMock,
    }),
  };
});

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, apiFetch: vi.fn() };
});

const apiFetchMock = vi.mocked(apiFetch);

function LoginStub() {
  const location = useLocation();
  const message = (location.state as { message?: string } | null)?.message;
  return <p>login{message ? `: ${message}` : ""}</p>;
}

function renderChange() {
  return render(
    <MemoryRouter initialEntries={["/trocar-senha"]}>
      <Routes>
        <Route path="/trocar-senha" element={<ChangePassword forced />} />
        <Route path="/entrar" element={<LoginStub />} />
        <Route path="/aluno" element={<p>área do aluno</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiFetchMock.mockReset();
  logoutMock.mockClear();
});

describe("ChangePassword — pós-troca exige novo login", () => {
  it("limpa a sessão e navega para /entrar com mensagem de sucesso", async () => {
    apiFetchMock.mockResolvedValue(undefined);
    const user = userEvent.setup();

    renderChange();

    await user.type(screen.getByLabelText("Nova senha"), "novaSenha123");
    await user.type(screen.getByLabelText("Confirmar nova senha"), "novaSenha123");
    await user.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    expect(await screen.findByText(/login: Senha alterada com sucesso/i)).toBeInTheDocument();
    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("área do aluno")).not.toBeInTheDocument();
  });

  it("não chama logout quando a API falha", async () => {
    apiFetchMock.mockRejectedValue(new Error("falha"));
    const user = userEvent.setup();

    renderChange();

    await user.type(screen.getByLabelText("Nova senha"), "novaSenha123");
    await user.type(screen.getByLabelText("Confirmar nova senha"), "novaSenha123");
    await user.click(screen.getByRole("button", { name: /salvar nova senha/i }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(logoutMock).not.toHaveBeenCalled();
  });
});
