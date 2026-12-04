const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "/api/v1";

if (import.meta.env.DEV && !import.meta.env.VITE_API_URL) {
  // Ajuda a diagnosticar: sem VITE_API_URL as chamadas batem no proprio Vite.
  console.warn(
    "[api] VITE_API_URL não definido. Defina em .env (raiz) e reinicie o pnpm dev.",
  );
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type RequestOptions = RequestInit & {
  csrf?: boolean;
  /** Nao tenta renovar a sessao neste pedido. */
  noRetry?: boolean;
};

type ErrorBody = { message?: string | string[] };

let authToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let sessionListener: ((token: string | null) => void) | null = null;

/** Guarda o token de acesso em memoria. Nunca vai para localStorage. */
export function setAuthToken(token: string | null): void {
  authToken = token;
}

/** Permite que o AuthProvider acompanhe renovacoes feitas pelo interceptor. */
export function setSessionListener(listener: ((token: string | null) => void) | null): void {
  sessionListener = listener;
}

/**
 * Renova a sessao pelo cookie de refresh. Uma unica chamada por vez, mesmo com
 * varias requisicoes tomando 401 ao mesmo tempo.
 */
async function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "x-destak-csrf": "1" },
      });

      if (!response.ok) {
        authToken = null;
        sessionListener?.(null);
        return false;
      }

      const data = (await response.json()) as { accessToken?: string };

      if (!data.accessToken) return false;

      authToken = data.accessToken;
      sessionListener?.(data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

const CONNECTION_ERROR =
  "Não foi possível conectar à API. Confira se ela está rodando (pnpm dev) e se a porta 3000 está livre.";

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { csrf, noRetry, ...init } = options;

  const send = () => {
    const headers = new Headers(init.headers);

    // FormData (upload de arquivo): o navegador define o boundary do multipart.
    if (init.body && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
    // Rotas que usam o cookie de sessao exigem este cabecalho (protecao de CSRF).
    if (csrf) headers.set("x-destak-csrf", "1");

    return fetch(`${API_URL}${path}`, { ...init, headers, credentials: "include" });
  };

  // Falha de rede nao e erro de credencial: merece mensagem propria.
  const attempt = async (): Promise<Response> => {
    try {
      return await send();
    } catch {
      throw new ApiError(0, CONNECTION_ERROR);
    }
  };

  let response = await attempt();

  // Token de 15 min expirou: renova uma vez e repete o pedido original.
  if (response.status === 401 && !noRetry && authToken && !path.startsWith("/auth/")) {
    const renewed = await refreshSession();

    if (renewed) {
      response = await attempt();
    }
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message = (body as ErrorBody | null)?.message;
    const text = Array.isArray(message) ? message.join(" ") : message;

    throw new ApiError(
      response.status,
      text ?? "Não foi possível concluir a solicitação. Tente de novo.",
    );
  }

  return body as T;
}
