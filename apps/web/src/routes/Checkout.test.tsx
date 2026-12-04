import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Checkout, checkoutRequestKey } from "./Checkout";
import { PaymentStatus } from "./PaymentStatus";

function renderCheckout(planId: string) {
  return render(
    <MemoryRouter initialEntries={[`/comprar/${planId}`]}>
      <Routes>
        <Route path="/comprar/:planId" element={<Checkout />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderPayment(token: string) {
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
    renderCheckout("plano-1");

    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível carregar/i);
  });
});

describe("Pagamento", () => {
  it("avisa quando a cobrança não é encontrada", async () => {
    renderPayment("token-invalido");

    expect(
      await screen.findByRole("heading", { name: /cobrança não encontrada/i }),
    ).toBeInTheDocument();
  });
});
