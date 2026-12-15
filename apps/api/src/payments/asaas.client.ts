import { Logger } from "@nestjs/common";

const TIMEOUT_MS = 30_000;

export class AsaasError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly description: string;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = "AsaasError";
    this.status = status;
    this.description = message;
    this.body = body;
    const code = (body as { errors?: { code?: unknown }[] } | null)?.errors?.[0]?.code;
    this.code = typeof code === "string" ? code : null;
  }
}

export type AsaasCustomerInput = {
  name: string;
  cpfCnpj: string;
  email: string | undefined;
  mobilePhone: string | undefined;
  externalReference: string | undefined;
  /** yyyy-MM-dd; usado no aviso de WhatsApp e no cadastro do cliente. */
  birthDate?: string | undefined;
  address?: string | undefined;
  addressNumber?: string | undefined;
  complement?: string | undefined;
  province?: string | undefined;
  postalCode?: string | undefined;
};

export type AsaasPaymentInput = {
  customer: string;
  billingType: "PIX" | "BOLETO" | "CREDIT_CARD";
  value: number;
  dueDate: string;
  description?: string;
  externalReference: string;
  installmentCount?: number;
  totalValue?: number;
  /**
   * Fatura hospedada: para onde o Asaas manda o pagador depois de pagar.
   * Sem esse callback, o cliente fica na tela do Asaas.
   */
  callbackSuccessUrl?: string;
};

export type AsaasRefund = {
  id: string;
  status: string;
  value: number;
  transactionReceiptUrl?: string;
};

export type AsaasPayment = {
  id: string;
  status: string;
  invoiceUrl?: string;
  bankSlipUrl?: string;
  value: number;
  billingType: string;
  externalReference?: string;
  /** Conciliacao de estornos: somente itens DONE contam como devolvidos. */
  refunds?: AsaasRefund[];
};

export type AsaasPixQrCode = {
  encodedImage: string;
  payload: string;
  expirationDate?: string;
};

/**
 * Cliente da API do Asaas (documentacao oficial docs.asaas.com, conferida em
 * 2026-11-16):
 *
 *  - base do sandbox: https://api-sandbox.asaas.com, paths /v3/...
 *    (sandbox.asaas.com/api/v3 tambem responde; mantemos configuravel);
 *  - autenticacao: header `access_token` com a chave SECRETA — so no servidor;
 *  - dinheiro em decimal; a conversao de/para centavos acontece aqui;
 *  - webhook: token proprio no header `asaas-access-token`;
 *  - cartao: NAO existe tokenizacao no navegador com chave publica. O fluxo
 *    seguro e a fatura hospedada (invoiceUrl) — dados de cartao nunca passam
 *    por este servidor.
 */
export class AsaasClient {
  private readonly logger = new Logger(AsaasClient.name);

  private get baseUrl(): string {
    return (process.env.ASAAS_BASE_URL ?? "https://api-sandbox.asaas.com").replace(/\/$/, "");
  }

  private get apiKey(): string {
    const key = process.env.ASAAS_API_KEY;
    if (!key) throw new AsaasError(503, "Asaas não configurado (ASAAS_API_KEY ausente)", null);
    return key;
  }

  isConfigured(): boolean {
    return Boolean(process.env.ASAAS_API_KEY);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "DestakAutoescola/1.0",
          access_token: this.apiKey,
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });

      const body: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          (body as { errors?: { description?: string }[] } | null)?.errors?.[0]?.description ??
          `Asaas respondeu ${response.status}`;

        this.logger.error(`Asaas ${path} falhou: ${response.status} ${message}`);
        throw new AsaasError(response.status, message, body);
      }

      return body as T;
    } catch (error) {
      if (error instanceof AsaasError) throw error;
      throw new AsaasError(502, "Não foi possível falar com o Asaas", null);
    } finally {
      clearTimeout(timer);
    }
  }

  async createCustomer(input: AsaasCustomerInput): Promise<{ id: string }> {
    return this.request<{ id: string }>("/v3/customers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async createPayment(input: AsaasPaymentInput): Promise<AsaasPayment> {
    return this.request<AsaasPayment>("/v3/payments", {
      method: "POST",
      body: JSON.stringify({
        customer: input.customer,
        billingType: input.billingType,
        value: input.value,
        dueDate: input.dueDate,
        ...(input.description ? { description: input.description.slice(0, 500) } : {}),
        externalReference: input.externalReference,
        ...(input.installmentCount && input.installmentCount > 1
          ? { installmentCount: input.installmentCount, totalValue: input.value }
          : {}),
        ...(input.callbackSuccessUrl
          ? { callback: { successUrl: input.callbackSuccessUrl, autoRedirect: true } }
          : {}),
      }),
    });
  }

  /** Recupera pagamento apos timeout, sem criar outro para a mesma referencia. */
  async findPaymentByExternalReference(reference: string): Promise<AsaasPayment | null> {
    const body = await this.request<{ data?: AsaasPayment[] }>(
      `/v3/payments?externalReference=${encodeURIComponent(reference)}`,
    );
    return body.data?.[0] ?? null;
  }

  async getPixQrCode(paymentId: string): Promise<AsaasPixQrCode> {
    return this.request<AsaasPixQrCode>(`/v3/payments/${paymentId}/pixQrCode`);
  }

  async refundPayment(paymentId: string, value?: number): Promise<{ id: string; status: string }> {
    return this.request<{ id: string; status: string }>(`/v3/payments/${paymentId}/refund`, {
      method: "POST",
      body: JSON.stringify(value === undefined ? {} : { value }),
    });
  }

  async getPayment(paymentId: string): Promise<AsaasPayment> {
    return this.request<AsaasPayment>(`/v3/payments/${paymentId}`);
  }
}

/** Converte centavos para o decimal que o Asaas espera. */
export function centsToDecimal(cents: number): number {
  return Math.round(cents) / 100;
}

/** Data de vencimento no formato AAAA-MM-DD. */
export function toAsaasDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
