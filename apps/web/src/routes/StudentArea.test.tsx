import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { StudentArea } from "./StudentArea";
import { apiFetch } from "@/lib/api";

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    useAuth: () => ({
      user: {
        id: "u1",
        name: "Aluno Teste",
        email: "aluno@destak.com.br",
        role: "STUDENT",
        mustChangePassword: false,
      },
      loading: false,
      login: vi.fn(),
      logout: vi.fn(),
    }),
  };
});

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, apiFetch: vi.fn() };
});

const apiFetchMock = vi.mocked(apiFetch);

const summary = {
  student: { name: "Aluno Teste", cpf: "52998224725", phone: "11999999999" },
  enrollment: {
    id: "enrollment-1",
    contractedLessons: 20,
    plan: { name: "Plano B", category: "B" },
  },
  nextLesson: null,
  counts: { done: 0, absent: 0, scheduled: 0, contracted: 0 },
};

function mockArea(chargeStatus: string) {
  apiFetchMock.mockImplementation(async (path: string) => {
    if (path === "/me/summary") return summary;
    if (path === "/me/lessons") return [];
    if (path === "/me/charges") {
      return [
        {
          id: "charge-1",
          publicToken: "token-1",
          kind: "PLAN",
          method: "PIX",
          status: chargeStatus,
          amountCents: 190000,
          installments: 1,
          dueDate: null,
          paidAt: "2026-11-01T00:00:00.000Z",
          invoiceUrl: null,
          description: "Plano B",
        },
      ];
    }
    throw new Error(`rota não mockada: ${path}`);
  });
}

function renderArea() {
  return render(
    <MemoryRouter initialEntries={["/aluno"]}>
      <StudentArea />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe("StudentArea — situação financeira", () => {
  it("mostra estorno parcial na lista de cobranças", async () => {
    mockArea("PARTIALLY_REFUNDED");
    renderArea();

    expect(await screen.findByText("estorno parcial")).toBeInTheDocument();
  });

  it("mostra estorno integral como estornado", async () => {
    mockArea("REFUNDED");
    renderArea();

    expect(await screen.findByText("estornado")).toBeInTheDocument();
  });
});
