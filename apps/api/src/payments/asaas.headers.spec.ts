import { AsaasClient, AsaasError } from "./asaas.client";

const FAKE_KEY = "$aact_test_FAKE";

function mockFetch(response: { ok: boolean; status?: number; body?: unknown }) {
  const fetchMock = jest.fn(async () => ({
    ok: response.ok,
    status: response.status ?? (response.ok ? 200 : 500),
    json: async () => response.body ?? {},
  }));

  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe("AsaasClient — headers e vazamento de segredo", () => {
  const originalKey = process.env.ASAAS_API_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.ASAAS_API_KEY = FAKE_KEY;
  });

  afterEach(() => {
    process.env.ASAAS_API_KEY = originalKey;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("toda requisição envia User-Agent fixo e access_token só no backend", async () => {
    const fetchMock = mockFetch({ ok: true, body: { id: "pay-1" } });

    await new AsaasClient().getPayment("pay-1");

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;

    expect(headers["User-Agent"]).toBe("DestakAutoescola/1.0");
    expect(headers.access_token).toBe(FAKE_KEY);
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("erro do gateway não expõe a API key na mensagem", async () => {
    mockFetch({ ok: false, status: 401, body: { errors: [{ description: "unauthorized" }] } });

    const error = await new AsaasClient().getPayment("pay-1").catch((cause) => cause);

    expect(error).toBeInstanceOf(AsaasError);
    expect((error as Error).message).not.toContain(FAKE_KEY);
  });
});
