import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PaymentStatus } from "./PaymentStatus";
import { apiFetch } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, apiFetch: vi.fn() };
});

const apiFetchMock = vi.mocked(apiFetch);

const baseCharge = {
  publicToken: "token-1",
  status: "PENDING",
  method: "BOLETO",
  amountCents: 190000,
  dueDate: "2026-12-10T00:00:00.000Z",
  paidAt: null,
  invoiceUrl: "https://invoice.exemplo/pay-1",
  pixPayload: null,
  buyerName: "Aluno Teste",
  planName: "Plano B",
  planCategory: "B",
  description: null,
};

function renderPayment() {
  return render(
    <MemoryRouter initialEntries={["/pagamento/token-1"]}>
      <Routes>
        <Route path="/pagamento/:token" element={<PaymentStatus />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe("PaymentStatus — estornos e cancelamento", () => {
  it("mostra estorno parcial sem oferecer pagamento novamente", async () => {
    apiFetchMock.mockResolvedValue({ ...baseCharge, status: "PARTIALLY_REFUNDED" });

    renderPayment();

    expect(await screen.findByRole("heading", { name: "estorno parcial" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /abrir no asaas/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copiar código pix/i })).not.toBeInTheDocument();
  });

  it("boleto cancelado esconde os links de pagamento e orienta nova cobrança", async () => {
    apiFetchMock.mockResolvedValue({ ...baseCharge, status: "CANCELED" });

    renderPayment();

    expect(await screen.findByRole("heading", { name: "cancelado" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /abrir no asaas/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /pagar com cartão/i })).not.toBeInTheDocument();
    expect(screen.getByText(/fale com a autoescola para gerar uma nova/i)).toBeInTheDocument();
  });

  it("boleto pendente continua com o link de pagamento", async () => {
    apiFetchMock.mockResolvedValue({ ...baseCharge });

    renderPayment();

    expect(await screen.findByRole("link", { name: /abrir no asaas/i })).toBeInTheDocument();
  });
});
