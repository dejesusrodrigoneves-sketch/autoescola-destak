import { UnauthorizedException } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthController } from "./auth.controller";
import type { AuthService, AuthResult, RequestMeta } from "./auth.service";

function makeRequest(overrides: Partial<Request> = {}): Request {
  return {
    headers: { origin: "http://localhost:5173", "x-destak-csrf": "1" },
    cookies: {},
    ip: "127.0.0.1",
    ...overrides,
  } as unknown as Request;
}

function makeResponse() {
  const res = {
    statusCode: 200,
    cookie: jest.fn(),
    clearCookie: jest.fn(),
    status(code: number) {
      this.statusCode = code;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number };
}

const result: AuthResult = {
  accessToken: "access",
  refreshToken: "refresh",
  user: {
    id: "u1",
    name: "Admin",
    email: "admin@teste.com",
    role: "ADMIN",
    mustChangePassword: false,
  },
};

describe("AuthController.refresh", () => {
  it("sem cookie de sessao responde 204 e nao tenta rotacionar", async () => {
    const auth = {
      rotate: jest.fn(async (_t: string | undefined, _m: RequestMeta) => result),
    } as unknown as AuthService;
    const controller = new AuthController(auth);
    const res = makeResponse();

    const out = await controller.refresh(makeRequest(), res);

    expect(res.statusCode).toBe(204);
    expect(out).toBeUndefined();
    expect(auth.rotate).not.toHaveBeenCalled();
  });

  it("com cookie valido chama rotate e devolve accessToken", async () => {
    const auth = {
      rotate: jest.fn(async (_t: string | undefined, _m: RequestMeta) => result),
    } as unknown as AuthService;
    const controller = new AuthController(auth);
    const res = makeResponse();
    const req = makeRequest({ cookies: { destak_refresh: "token" } });

    const out = await controller.refresh(req, res);

    expect(auth.rotate).toHaveBeenCalledWith("token", expect.anything());
    expect(out).toEqual({ accessToken: "access", user: result.user });
  });

  it("cookie invalido continua 401 (sessao expirada)", async () => {
    const auth = {
      rotate: jest.fn(async () => {
        throw new UnauthorizedException("Sessão inválida");
      }),
    } as unknown as AuthService;
    const controller = new AuthController(auth);
    const res = makeResponse();
    const req = makeRequest({ cookies: { destak_refresh: "ruim" } });

    await expect(controller.refresh(req, res)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
