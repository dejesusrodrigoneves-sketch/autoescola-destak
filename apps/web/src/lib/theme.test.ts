import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyTheme, currentTheme, initTheme, toggleTheme, watchTheme } from "./theme";

describe("lib/theme — dark mode do design system Cursor", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    vi.unstubAllGlobals();
  });

  function mockSystem(prefersDark: boolean) {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: prefersDark && query.includes("prefers-color-scheme: dark"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  }

  it("initTheme aplica a preferencia do sistema quando nada foi salvo", () => {
    mockSystem(true);
    expect(initTheme()).toBe("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("toggleTheme alterna, reflete no documento e persiste no localStorage", () => {
    mockSystem(false);
    initTheme();
    expect(toggleTheme()).toBe("dark");
    expect(currentTheme()).toBe("dark");
    expect(localStorage.getItem("destak.theme")).toBe("dark");
    expect(toggleTheme()).toBe("light");
    expect(localStorage.getItem("destak.theme")).toBe("light");
  });

  it("initTheme respeita escolha salva acima da preferencia do sistema", () => {
    mockSystem(true);
    localStorage.setItem("destak.theme", "light");
    expect(initTheme()).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("watchTheme re-aplica o tema em evento storage de outra aba", () => {
    mockSystem(false);
    initTheme();
    const onChange = vi.fn();
    const stop = watchTheme(onChange);

    window.dispatchEvent(new StorageEvent("storage", { key: "destak.theme", newValue: "dark" }));
    expect(currentTheme()).toBe("dark");
    expect(onChange).toHaveBeenCalledWith("dark");

    stop();
    window.dispatchEvent(new StorageEvent("storage", { key: "outro", newValue: "light" }));
    expect(currentTheme()).toBe("dark");
  });
});
