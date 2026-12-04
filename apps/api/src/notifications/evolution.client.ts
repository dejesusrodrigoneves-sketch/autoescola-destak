import { Logger } from "@nestjs/common";

const TIMEOUT_MS = 15_000;

export class EvolutionError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "EvolutionError";
    this.status = status;
  }
}

export type EvolutionConnectionState = {
  instance: string;
  state: string;
};

export type EvolutionQrCode = {
  state: string;
  base64: string | null;
  code: string | null;
  pairingCode: string | null;
};

/**
 * Normaliza telefone BR: so digitos; 10-11 digitos ganha prefixo 55;
 * 12-13 digitos comecando em 55 passa direto. Retorna null se invalido.
 */
export function normalizePhoneBR(input: string): string | null {
  const digits = input.replace(/\D/g, "");

  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;

  return null;
}

/**
 * Cliente da Evolution API v2 (self-hosted, modo QR Code/Baileys).
 *
 * Endpoints usados (conferidos no codigo-fonte da v2.3.7):
 *   POST /instance/create                  header: apikey
 *   GET  /instance/connect/{instance}      header: apikey  -> QR code
 *   GET  /instance/connectionState/{instance}  header: apikey
 *   DELETE /instance/delete/{instance}     header: apikey
 *   POST /message/sendText/{instance}      header: apikey
 *
 * O nome da instancia vem da setting `evolution.instance` quando definida
 * (lida por quem instancia este cliente), com fallback na env EVOLUTION_INSTANCE.
 */
export class EvolutionClient {
  private readonly logger = new Logger(EvolutionClient.name);

  /** Nome da instancia ativa; pode ser sobrescrito pela setting do banco. */
  private instanceOverride: string | null = null;

  setInstanceName(name: string | null): void {
    this.instanceOverride = name && name.trim() ? name.trim() : null;
  }

  private get baseUrl(): string {
    return (process.env.EVOLUTION_BASE_URL ?? "").replace(/\/$/, "");
  }

  private get apiKey(): string {
    return process.env.EVOLUTION_API_KEY ?? "";
  }

  get instance(): string {
    return this.instanceOverride ?? process.env.EVOLUTION_INSTANCE ?? "destak";
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  /** "true" quando a env esta vazia: nesse caso o envio e simulado (dev). */
  isSimulated(): boolean {
    return !this.isConfigured();
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.baseUrl) {
      throw new EvolutionError(503, "Evolution API não configurada");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          apikey: this.apiKey,
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });

      const body: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          (body as { message?: string | string[] } | null)?.message ??
          (body as { response?: { message?: string | string[] } } | null)?.response?.message ??
          `Evolution respondeu ${response.status}`;

        throw new EvolutionError(
          response.status,
          Array.isArray(message) ? message.join(" ") : String(message),
        );
      }

      return body as T;
    } catch (error) {
      if (error instanceof EvolutionError) throw error;
      throw new EvolutionError(502, "Não foi possível falar com a Evolution API");
    } finally {
      clearTimeout(timer);
    }
  }

  /** Envia texto. `destination` em dígitos, com código do país (ex.: 5511...). */
  async sendText(destination: string, text: string, instanceName?: string): Promise<void> {
    const instance = instanceName ?? this.instance;
    await this.request(`/message/sendText/${encodeURIComponent(instance)}`, {
      method: "POST",
      body: JSON.stringify({ number: destination.replace(/\D/g, ""), text }),
    });
  }

  async connectionState(instanceName?: string): Promise<EvolutionConnectionState> {
    const instance = instanceName ?? this.instance;
    const body = await this.request<{ instance?: { state?: string }; state?: string }>(
      `/instance/connectionState/${encodeURIComponent(instance)}`,
    );

    return {
      instance,
      state: body.instance?.state ?? body.state ?? "unknown",
    };
  }

  /** true se a instancia existe na Evolution; false quando ela responde 404 "does not exist". */
  async instanceExists(instanceName: string): Promise<boolean> {
    try {
      await this.connectionState(instanceName);
      return true;
    } catch (error) {
      if (error instanceof EvolutionError && error.status === 404) return false;
      throw error;
    }
  }

  /**
   * Cria a instancia com QR ligado. Faz fallback no campo `integration`
   * porque alguns deploys custom rejeitam "WHATSAPP-BAILEYS".
   */
  async createInstance(instanceName: string, number?: string): Promise<void> {
    const candidates: (string | undefined)[] = [
      process.env.EVOLUTION_INTEGRATION,
      "WHATSAPP-BAILEYS",
      undefined,
      "whatsapp-baileys",
    ];

    let lastError: EvolutionError | null = null;

    for (const integration of candidates) {
      try {
        await this.request("/instance/create", {
          method: "POST",
          body: JSON.stringify({
            instanceName,
            ...(integration ? { integration } : {}),
            qrcode: true,
            ...(number ? { number } : {}),
          }),
        });
        return;
      } catch (error) {
        if (error instanceof EvolutionError && error.status === 400 && /invalid integration/i.test(error.message)) {
          lastError = error;
          this.logger.warn(`integration "${integration ?? "(omitido)"}" rejeitada; tentando proximo`);
          continue;
        }
        throw error;
      }
    }

    throw lastError ?? new EvolutionError(400, "Nenhum valor de integration aceito pela Evolution");
  }

  /** Gera/retorna o QR da instancia. Se ja esta open, retorna so o estado. */
  async qrCode(instanceName?: string): Promise<EvolutionQrCode> {
    const instance = instanceName ?? this.instance;

    const state = await this.connectionState(instance).catch(() => null);
    if (state && state.state === "open") {
      return { state: "open", base64: null, code: null, pairingCode: null };
    }

    const body = await this.request<{
      qrcode?: { base64?: string; code?: string; pairingCode?: string };
      pairingCode?: string;
      instance?: { status?: string };
    }>(`/instance/connect/${encodeURIComponent(instance)}`);

    return {
      state: body.instance?.status ?? state?.state ?? "connecting",
      base64: body.qrcode?.base64 ?? null,
      code: body.qrcode?.code ?? null,
      pairingCode: body.qrcode?.pairingCode ?? body.pairingCode ?? null,
    };
  }

  async deleteInstance(instanceName?: string): Promise<void> {
    const instance = instanceName ?? this.instance;
    await this.request(`/instance/delete/${encodeURIComponent(instance)}`, { method: "DELETE" });
  }
}
