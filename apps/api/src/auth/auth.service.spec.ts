import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { JwtService } from "@nestjs/jwt";
import { hash, verify } from "@node-rs/argon2";
import { AuthService } from "./auth.service";
import type { PrismaService } from "../prisma/prisma.service";

jest.mock("@node-rs/argon2", () => ({
  hash: jest.fn(async () => "hash-fake"),
  verify: jest.fn(async () => true),
}));

const mockedVerify = verify as unknown as jest.Mock;
const mockedHash = hash as unknown as jest.Mock;

const baseUser = {
  id: "user-1",
  name: "Aluno",
  email: "aluno@example.com",
  passwordHash: "hash-fake",
  role: "STUDENT",
  status: "ACTIVE",
  mustChangePassword: false,
  failedAttempts: 0,
  lockedUntil: null as Date | null,
  lastLoginAt: null,
};

function makeService(db: Record<string, unknown>) {
  const prisma = { db } as unknown as PrismaService;
  const jwt = { signAsync: jest.fn(async () => "access-token") } as unknown as JwtService;
  return new AuthService(prisma, jwt);
}

const meta = { ip: "127.0.0.1", userAgent: "jest" };

describe("AuthService.login", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedVerify.mockResolvedValue(true);
  });

  it("rejeita e-mail inexistente sem revelar que nao existe", async () => {
    const service = makeService({ user: { findUnique: jest.fn(async () => null) } });

    await expect(service.login("nao@existe.com", "senha123", meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    // hash e chamado para gastar tempo parecido com o verify
    expect(mockedHash).toHaveBeenCalled();
  });

  it("falha nativa do hash/verify vira 401, nunca 500", async () => {
    mockedHash.mockRejectedValueOnce(new Error("native addon fail"));
    const service = makeService({ user: { findUnique: jest.fn(async () => null) } });

    await expect(service.login("nao@existe.com", "senha123", meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.login("nao@existe.com", "senha123", meta)).rejects.toMatchObject({
      message: "E-mail ou senha inválidos",
    });
  });

  it("senha errada com verify falhando vira 401, nunca 500", async () => {
    mockedVerify.mockRejectedValueOnce(new Error("native addon fail"));
    const service = makeService({
      user: { findUnique: jest.fn(async () => baseUser), update: jest.fn(async () => baseUser) },
    });

    await expect(service.login("aluno@example.com", "senha123", meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("incrementa tentativas quando a senha esta errada", async () => {
    mockedVerify.mockResolvedValueOnce(false);

    const update = jest.fn(async () => baseUser);
    const service = makeService({
      user: { findUnique: jest.fn(async () => baseUser), update },
    });

    await expect(service.login("aluno@example.com", "errada123", meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ failedAttempts: 1 }) }),
    );
  });

  it("bloqueia conta temporariamente bloqueada", async () => {
    const service = makeService({
      user: {
        findUnique: jest.fn(async () => ({
          ...baseUser,
          lockedUntil: new Date(Date.now() + 60_000),
        })),
      },
    });

    await expect(service.login("aluno@example.com", "senha123", meta)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("recusa conta que nao esta ativa", async () => {
    const service = makeService({
      user: { findUnique: jest.fn(async () => ({ ...baseUser, status: "BLOCKED" })) },
    });

    await expect(service.login("aluno@example.com", "senha123", meta)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("cria sessao e devolve token no login valido", async () => {
    const create = jest.fn(async () => ({ id: "session-1" }));
    const service = makeService({
      user: { findUnique: jest.fn(async () => baseUser), update: jest.fn(async () => baseUser) },
      session: { create },
    });

    const result = await service.login("aluno@example.com", "senha123", meta);

    expect(result.accessToken).toBe("access-token");
    expect(result.user.email).toBe("aluno@example.com");
    expect(result.refreshToken).toHaveLength(64);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("AuthService.rotate", () => {
  it("revoga a familia inteira quando o refresh e reutilizado", async () => {
    const updateMany = jest.fn(async () => ({ count: 2 }));
    const service = makeService({
      session: {
        findUnique: jest.fn(async () => ({
          id: "session-1",
          familyId: "family-1",
          revokedAt: new Date(),
          expiresAt: new Date(Date.now() + 60_000),
          userId: baseUser.id,
          user: baseUser,
        })),
        updateMany,
      },
    });

    await expect(service.rotate("token-antigo", meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { familyId: "family-1", revokedAt: null } }),
    );
  });

  it("recusa quando nao ha cookie de sessao", async () => {
    const service = makeService({ session: {} });

    await expect(service.rotate(undefined, meta)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe("AuthService — rotação atômica e invalidação pós-senha", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedVerify.mockResolvedValue(true);
  });

  it("duas renovações paralelas: uma vence e a perdedora revoga a família", async () => {
    const sessionRecord = {
      id: "session-1",
      familyId: "family-1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      userId: baseUser.id,
      user: baseUser,
    };

    const updateMany = jest
      .fn()
      .mockResolvedValueOnce({ count: 1 }) // vencedora consome a linha
      .mockResolvedValueOnce({ count: 0 }) // perdedora nao consegue consumir
      .mockResolvedValue({ count: 1 }); // revogacao da familia

    const service = makeService({
      session: {
        updateMany,
        findUnique: jest.fn(async () => sessionRecord),
        create: jest.fn(async () => ({ id: "session-2" })),
      },
    });

    const results = await Promise.allSettled([
      service.rotate("mesmo-token", meta),
      service.rotate("mesmo-token", meta),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(UnauthorizedException);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { familyId: "family-1", revokedAt: null } }),
    );
  });

  it("troca da própria senha incrementa authVersion e revoga todas as sessões", async () => {
    const userUpdate = jest.fn(async () => baseUser);
    const sessionUpdateMany = jest.fn(async () => ({ count: 1 }));

    const service = makeService({
      user: { findUnique: jest.fn(async () => baseUser), update: userUpdate },
      session: { updateMany: sessionUpdateMany },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    });

    await service.changePassword("user-1", "novaSenha123");

    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ authVersion: { increment: 1 } }),
      }),
    );
    expect(sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1", revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });

  it("primeiro acesso incrementa authVersion e revoga sessões antigas", async () => {
    const userUpdate = jest.fn(async () => baseUser);
    const sessionUpdateMany = jest.fn(async () => ({ count: 1 }));

    const service = makeService({
      passwordResetToken: {
        findUnique: jest.fn(async () => ({
          id: "token-1",
          userId: "user-1",
          usedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
        })),
        update: jest.fn(async () => ({})),
      },
      user: { update: userUpdate },
      session: { updateMany: sessionUpdateMany },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    });

    await service.firstAccess("token-primeiro-acesso", "novaSenha123");

    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ authVersion: { increment: 1 } }),
      }),
    );
    expect(sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1", revokedAt: null } }),
    );
  });
});
