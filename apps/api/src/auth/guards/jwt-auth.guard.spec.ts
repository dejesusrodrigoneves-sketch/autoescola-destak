import type { ExecutionContext } from "@nestjs/common";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { JwtAuthGuard, type AuthenticatedRequest } from "./jwt-auth.guard";
import type { JwtService } from "@nestjs/jwt";
import type { PrismaService } from "../../prisma/prisma.service";
import type { Reflector } from "@nestjs/core";

const baseUser = {
  id: "user-1",
  role: "ADMIN",
  status: "ACTIVE",
  mustChangePassword: false,
  authVersion: 3,
};

function makeContext(): { request: AuthenticatedRequest; context: ExecutionContext } {
  const request = {
    headers: { authorization: "Bearer token-valido" },
  } as AuthenticatedRequest;

  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;

  return { request, context };
}

function makeGuard(options: {
  payload?: { sub: string; role: string; ver?: number } | null;
  user?: Record<string, unknown> | null;
  allowProvisional?: boolean;
}) {
  const jwt = {
    verifyAsync: jest.fn(async () => {
      if (!options.payload) throw new Error("assinatura inválida");
      return options.payload;
    }),
  } as unknown as JwtService;

  const prisma = {
    db: { user: { findUnique: jest.fn(async () => options.user ?? null) } },
  } as unknown as PrismaService;

  const reflector = {
    getAllAndOverride: jest.fn(() => options.allowProvisional ?? false),
  } as unknown as Reflector;

  return new JwtAuthGuard(jwt, prisma, reflector);
}

const validPayload = { sub: "user-1", role: "ADMIN", ver: 3 };

describe("JwtAuthGuard — autorização com o usuário atual do banco", () => {
  it("aceita usuário ativo com papel e versão coerentes", async () => {
    const { request, context } = makeContext();
    const guard = makeGuard({ payload: validPayload, user: baseUser });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({ id: "user-1", role: "ADMIN", mustChangePassword: false });
  });

  it.each(["BLOCKED", "INACTIVE", "PENDING"])("status %s perde acesso (403)", async (status) => {
    const { context } = makeContext();
    const guard = makeGuard({ payload: validPayload, user: { ...baseUser, status } });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("papel alterado no banco derruba o token antigo (403)", async () => {
    const { context } = makeContext();
    const guard = makeGuard({ payload: validPayload, user: { ...baseUser, role: "STUDENT" } });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("authVersion divergente invalida a sessão (401)", async () => {
    const { context } = makeContext();
    const guard = makeGuard({ payload: { ...validPayload, ver: 1 }, user: baseUser });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("token antigo sem ver é rejeitado (401)", async () => {
    const { context } = makeContext();
    const guard = makeGuard({ payload: { sub: "user-1", role: "ADMIN" }, user: baseUser });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("usuário inexistente no banco (401)", async () => {
    const { context } = makeContext();
    const guard = makeGuard({ payload: validPayload, user: null });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("senha provisória não acessa rota comum (403)", async () => {
    const { context } = makeContext();
    const guard = makeGuard({
      payload: validPayload,
      user: { ...baseUser, mustChangePassword: true },
      allowProvisional: false,
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("senha provisória acessa apenas rotas marcadas com @AllowProvisional", async () => {
    const { context } = makeContext();
    const guard = makeGuard({
      payload: validPayload,
      user: { ...baseUser, mustChangePassword: true },
      allowProvisional: true,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });
});
