/**
 * Bootstrap de tema (light/dark) — plano cursor-design-migration, Task 1.
 *
 * Precedencia: preferencia salva no localStorage > preferencia do sistema.
 * `initTheme` roda antes do primeiro render (main.tsx e entry-server via no-op)
 * para nunca haver flash entre HTML estatico e hidratacao.
 */

export type Theme = "light" | "dark";

const STORAGE_KEY = "destak.theme";

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Le o tema efetivo atual do documento. */
export function currentTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

/** Aplica o tema ao documento (atributo data-theme). */
export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
}

/** Restaura o tema salvo (ou a preferencia do sistema) e aplica. Idempotente. */
export function initTheme(): Theme {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage indisponivel (modo privado etc.): segue com preferencia do sistema
  }
  const theme: Theme = stored === "dark" || stored === "light" ? stored : systemPrefersDark() ? "dark" : "light";
  applyTheme(theme);
  return theme;
}

/** Alterna light <-> dark, persistindo a escolha. Retorna o novo tema. */
export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === "light" ? "dark" : "light";
  applyTheme(next);
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // sem persistencia possivel; o tema aplicado na sessao vale ate recarregar
  }
  return next;
}

/**
 * Sincroniza abas: quando outra aba muda o storage, re-aplica o tema.
 * Retorna a funcao de limpeza.
 */
export function watchTheme(onChange?: (theme: Theme) => void): () => void {
  const handler = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    const theme: Theme = event.newValue === "dark" ? "dark" : "light";
    applyTheme(theme);
    onChange?.(theme);
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}
