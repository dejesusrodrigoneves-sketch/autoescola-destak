import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Checkout, checkoutRequestKey } from "./Checkout";
import { PaymentStatus } from "./PaymentStatus";
import { apiFetch } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual("@/lib/api");
  return { ...actual, apiFetch: vi.fn() };
});

const apiFetchMock = vi.mocked(apiFetch);

const MOCK_PLAN = {
  id: "plano-1",
  name: "Curso Completo",
  category: "CNH B",
  description: "Tudo incluso",
  priceCents: 250000,
  maxInstallments: 12,
  includes: ["Aulas teóricas", "Aulas práticas"],
};

function renderCheckout(planId: string, opts: { failPlans?: boolean } = {}) {
  apiFetchMock.mockReset();
  if (!opts.failPlans) {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === "/public/plans") {
        return [MOCK_PLAN];
      }
      throw new Error(`rota não mockada: ${path}`);
    });
  } else {
    apiFetchMock.mockRejectedValue(new Error("falha"));
  }

  return render(
    <MemoryRouter initialEntries={[`/comprar/${planId}`]}>
      <Routes>
        <Route path="/comprar/:planId" element={<Checkout />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderPayment(
  token: string,
  opts: { status?: string; mockRejected?: boolean; mockCharge?: object } = {},
) {
  if (!opts.mockRejected) {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue({
      publicToken: token,
      status: opts.status ?? "PENDING",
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
      ...opts.mockCharge,
    });
  }

  return render(
    <MemoryRouter initialEntries={[`/pagamento/${token}`]}>
      <Routes>
        <Route path="/pagamento/:token" element={<PaymentStatus />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("checkoutRequestKey", () => {
  it("reutiliza a chave somente para repetir exatamente o mesmo payload", () => {
    const previous = { payload: "{\"cpf\":\"52998224725\"}", key: KEY_1 };

    expect(checkoutRequestKey(previous.payload, previous)).toBe(KEY_1);
    expect(checkoutRequestKey("{\"cpf\":\"11144477735\"}", previous)).not.toBe(KEY_1);
  });

  it("gera UUIDs novos para mudanças de plano ou método", () => {
    const previous = { payload: "plan-1:PIX", key: KEY_1 };
    const changedPlan = checkoutRequestKey("plan-2:PIX", previous);
    const changedMethod = checkoutRequestKey("plan-1:BOLETO", previous);

    expect(changedPlan).toMatch(UUID_PATTERN);
    expect(changedMethod).toMatch(UUID_PATTERN);
    expect(changedPlan).not.toBe(changedMethod);
  });
});

const KEY_1 = "11111111-1111-4111-8111-111111111111";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("Checkout", () => {
  it("mostra o título da tela", async () => {
    renderCheckout("plano-1");

    expect(
      await screen.findByRole("heading", { name: /fechar matrícula/i }),
    ).toBeInTheDocument();
  });

  it("avisa quando a API não responde", async () => {
    renderCheckout("plano-1", { failPlans: true });

    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível carregar/i);
  });

  it("exige o aceite de WhatsApp junto com os termos antes de liberar o envio", async () => {
    renderCheckout("plano-1");

    // O heading existe desde o 1º render; esperamos o próprio checkbox para não
    // consultar a tela enquanto o plano ainda está carregando.
    const whatsappConsent = await screen.findByRole("checkbox", {
      name: /whatsapp/i,
    });
    const submit = screen.getByRole("button", { name: /ir para o pagamento/i });

    expect(submit).toBeDisabled();
    expect(whatsappConsent).not.toBeChecked();
  });
});

describe("Pagamento", () => {
  it("avisa quando a cobrança não é encontrada", async () => {
    renderPayment("token-invalido", { mockRejected: true });

    expect(
      await screen.findByRole("heading", { name: /cobrança não encontrada/i }),
    ).toBeInTheDocument();
  });
});