import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

import { apiFetch } from "@/lib/api";
import {
  CONTENT_CHANGED_EVENT,
  loadPublicContent,
  notifyContentChanged,
} from "./public-content";

const apiFetchMock = vi.mocked(apiFetch);

const content = { "hero.titleLine1": "Nova CNH" };
const plans = [{ id: "p1", name: "Plano B", category: "B", description: null, priceCents: 100, maxInstallments: 1, includes: [], highlight: false }];
const carousels = { testimonials: [], photos: [] };
const settings = { "contact.whatsapp": "5511999999999" };

function mockOk() {
  apiFetchMock.mockImplementation(async (path: string) => {
    if (path === "/public/content") return content;
    if (path === "/public/plans") return plans;
    if (path === "/public/carousels") return carousels;
    if (path === "/public/settings") return settings;
    throw new Error("rota inesperada " + path);
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe("loadPublicContent", () => {
  it("busca os quatro endpoints e monta o payload combinado", async () => {
    mockOk();

    const payload = await loadPublicContent();

    expect(payload).toEqual({ text: content, plans, carousels, settings });
    expect(apiFetchMock).toHaveBeenCalledWith("/public/content");
    expect(apiFetchMock).toHaveBeenCalledWith("/public/plans");
    expect(apiFetchMock).toHaveBeenCalledWith("/public/carousels");
    expect(apiFetchMock).toHaveBeenCalledWith("/public/settings");
  });

  it("devolve null (stale) se qualquer endpoint falhar, sem lancar erro", async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === "/public/plans") throw new Error("api fora");
      if (path === "/public/content") return content;
      if (path === "/public/carousels") return carousels;
      return settings;
    });

    await expect(loadPublicContent()).resolves.toBeNull();
  });
});

describe("notifyContentChanged", () => {
  it("dispara o evento destak:content-changed no window", () => {
    const seen: string[] = [];
    const listener = () => seen.push(CONTENT_CHANGED_EVENT);
    window.addEventListener(CONTENT_CHANGED_EVENT, listener);
    try {
      notifyContentChanged();
      expect(seen).toEqual([CONTENT_CHANGED_EVENT]);
    } finally {
      window.removeEventListener(CONTENT_CHANGED_EVENT, listener);
    }
  });
});
