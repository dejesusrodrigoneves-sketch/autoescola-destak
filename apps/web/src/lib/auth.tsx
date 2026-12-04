import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ApiError, apiFetch, setAuthToken, setSessionListener } from "./api";

export type Role = "ADMIN" | "INSTRUCTOR" | "STUDENT";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
};

type LoginResponse = { accessToken: string; user: AuthUser };

type AuthContextValue = {
  user: AuthUser | null;
  accessToken: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Rota inicial de cada perfil depois do login. */
export function homeForRole(role: Role): string {
  if (role === "ADMIN") return "/admin";
  if (role === "INSTRUCTOR") return "/instrutor";
  return "/aluno";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Ao abrir a pagina, tenta reconstruir a sessao pelo cookie de refresh.
  useEffect(() => {
    let active = true;

    async function restore() {
      // Em teste nao bate na rede: mantem o componente deterministico.
      if (import.meta.env.MODE === "test") {
        setLoading(false);
        return;
      }

      try {
        const data = await apiFetch<LoginResponse | undefined>("/auth/refresh", {
          method: "POST",
          csrf: true,
        });

        if (!active) return;
        // 204 = sem cookie de sessao: visitante anonimo, nao e erro.
        if (!data) {
          setUser(null);
          setAccessToken(null);
          setAuthToken(null);
          return;
        }
        setUser(data.user);
        setAccessToken(data.accessToken);
        setAuthToken(data.accessToken);
      } catch (error) {
        if (!active) return;
        // Cookie de sessao invalido/expirado: limpa uma vez para nao repetir
        // 401 no console a cada load. Visitante sem cookie recebe 204 do server.
        if (error instanceof ApiError && error.status === 401) {
          await apiFetch("/auth/logout", {
            method: "POST",
            csrf: true,
            noRetry: true,
          }).catch(() => undefined);
        }
        setUser(null);
        setAccessToken(null);
        setAuthToken(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    void restore();

    return () => {
      active = false;
    };
  }, []);

  // Intersecao com o interceptor de 401: mantem o estado alinhado quando a
  // sessao e renovada sem passar pelo login.
  useEffect(() => {
    setSessionListener((token) => setAccessToken(token));

    return () => setSessionListener(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiFetch<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    setUser(data.user);
    setAccessToken(data.accessToken);
    setAuthToken(data.accessToken);

    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch<void>("/auth/logout", { method: "POST", csrf: true });
    } catch (error) {
      // Sessao ja invalida tambem encerra no cliente.
      if (!(error instanceof ApiError)) throw error;
    } finally {
      setUser(null);
      setAccessToken(null);
      setAuthToken(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, accessToken, loading, login, logout }),
    [user, accessToken, loading, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth precisa estar dentro de AuthProvider");
  }

  return context;
}
