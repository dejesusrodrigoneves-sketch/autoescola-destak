import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { hash, verify } from "@node-rs/argon2";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  generateProvisionalPassword,
  generateToken,
  hashToken,
  passwordProblem,
} from "./token.util";

const REFRESH_TTL_DAYS = 30;
const FIRST_ACCESS_HOURS = 24;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export type Role = "ADMIN" | "INSTRUCTOR" | "STUDENT";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
};

export type AuthResult = {
  accessToken: string;
  user: AuthUser;
  refreshToken: string;
};

export type RequestMeta = {
  ip: string | null;
  userAgent: string | null;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  private requireDb(): PrismaClient {
    const db = this.prisma.db;
    if (!db) {
      throw new ServiceUnavailableException("Banco de dados indisponível");
    }
    return db;
  }

  private toAuthUser(user: {
    id: string;
    name: string;
    email: string;
    role: string;
    mustChangePassword: boolean;
  }): AuthUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as Role,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private sign(user: { id: string; role: string; authVersion: number }): Promise<string> {
    return this.jwt.signAsync({ sub: user.id, role: user.role, ver: user.authVersion });
  }

  private async createSession(
    db: PrismaClient,
    userId: string,
    familyId: string,
    meta: RequestMeta,
  ): Promise<string> {
    const token = generateToken();

    await db.session.create({
      data: {
        userId,
        familyId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });

    return token;
  }

  async login(email: string, password: string, meta: RequestMeta): Promise<AuthResult> {
    const db = this.requireDb();
    const normalized = email.trim().toLowerCase();

    const user = await db.user.findUnique({ where: { email: normalized } });

    if (!user) {
      // Custo parecido com o verify, para nao revelar se o e-mail existe.
      // Falha do addon nativo (hash) aqui e erro de credencial: sempre 401.
      await hash(password).catch(() => undefined);
      throw new UnauthorizedException("E-mail ou senha inválidos");
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException("Conta temporariamente bloqueada. Tente de novo mais tarde.");
    }

    const valid = await verify(user.passwordHash, password).catch(() => false);

    if (!valid) {
      const failedAttempts = user.failedAttempts + 1;

      await db.user.update({
        where: { id: user.id },
        data: {
          failedAttempts,
          lockedUntil:
            failedAttempts >= MAX_FAILED_ATTEMPTS
              ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
              : null,
        },
      });

      throw new UnauthorizedException("E-mail ou senha inválidos");
    }

    if (user.status !== "ACTIVE") {
      throw new ForbiddenException("Conta inativa. Fale com a autoescola.");
    }

    await db.user.update({
      where: { id: user.id },
      data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const refreshToken = await this.createSession(db, user.id, generateToken(), meta);

    return {
      accessToken: await this.sign(user),
      user: this.toAuthUser(user),
      refreshToken,
    };
  }

  /** Rotaciona o refresh. Reuso de token revogado derruba a familia inteira. */
  async rotate(rawToken: string | undefined, meta: RequestMeta): Promise<AuthResult> {
    const db = this.requireDb();

    if (!rawToken) {
      throw new UnauthorizedException("Sessão ausente");
    }

    const tokenHash = hashToken(rawToken);

    // Consumo ATOMICO: duas renovacoes paralelas nao geram duas sessoes.
    const consumed = await db.session.updateMany({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });

    if (consumed.count !== 1) {
      const existing = await db.session.findUnique({
        where: { tokenHash },
        select: { familyId: true },
      });

      if (existing) {
        await db.session.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        this.logger.warn(`Reuso/corrida de refresh; familia ${existing.familyId} revogada.`);
      }

      throw new UnauthorizedException("Sessão inválida");
    }

    const session = await db.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session) {
      throw new UnauthorizedException("Sessão inválida");
    }

    if (session.user.status !== "ACTIVE") {
      throw new ForbiddenException("Conta inativa. Fale com a autoescola.");
    }

    // Nova sessao so nasce depois de a antiga ter sido consumida.
    const refreshToken = await this.createSession(db, session.userId, session.familyId, meta);

    return {
      accessToken: await this.sign(session.user),
      user: this.toAuthUser(session.user),
      refreshToken,
    };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    const db = this.requireDb();
    if (!rawToken) return;

    await db.session.updateMany({
      where: { tokenHash: hashToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Troca a propria senha. Nao pede a antiga: a sessao ja prova quem e. */
  async changePassword(userId: string, newPassword: string): Promise<void> {
    const db = this.requireDb();

    const problem = passwordProblem(newPassword);
    if (problem) throw new BadRequestException(problem);

    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException("Sessão inválida");

    await db.$transaction([
      db.user.update({
        where: { id: userId },
        data: {
          passwordHash: await hash(newPassword),
          mustChangePassword: false,
          authVersion: { increment: 1 },
        },
      }),
      // Depois da troca, TODAS as sessoes caem (novo login obrigatorio).
      db.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  /**
   * Admin redefine a senha de outro usuario. Exige a senha ATUAL do admin
   * requisitante (decisao do dono). Gera provisoria se nao vier no pedido.
   * A provisoria nunca e enviada por mensagem — so aparece na resposta, uma vez.
   * O alvo e obrigado a trocar no proximo acesso e as sessoes dele caem.
   */
  async adminResetPassword(
    targetId: string,
    requesterId: string,
    currentPassword: string,
    newPassword?: string,
  ): Promise<{ provisionalPassword?: string }> {
    const db = this.requireDb();

    const requester = await db.user.findUnique({ where: { id: requesterId } });
    if (!requester) throw new UnauthorizedException("Sessão inválida");

    const ok = await verify(requester.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException("Senha atual incorreta");

    const target = await db.user.findUnique({ where: { id: targetId } });
    if (!target) throw new NotFoundException("Usuário não encontrado");

    let provisional: string | undefined;
    let password = newPassword;

    if (!password) {
      provisional = generateProvisionalPassword();
      password = provisional;
    } else {
      const problem = passwordProblem(password);
      if (problem) throw new BadRequestException(problem);
    }

    await db.$transaction([
      db.user.update({
        where: { id: targetId },
        data: {
          passwordHash: await hash(password),
          mustChangePassword: true,
          authVersion: { increment: 1 },
        },
      }),
      db.session.updateMany({
        where: { userId: targetId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return provisional ? { provisionalPassword: provisional } : {};
  }

  /**
   * Admin cria novo admin ou instrutor com senha provisoria (obrigatoria a
   * troca no primeiro acesso). Exige a senha atual do admin requisitante.
   */
  async adminCreateUser(
    input: { name: string; email: string; role: "ADMIN" | "INSTRUCTOR"; password?: string },
    requesterId: string,
    currentPassword: string,
  ): Promise<{ id: string; provisionalPassword?: string }> {
    const db = this.requireDb();

    const requester = await db.user.findUnique({ where: { id: requesterId } });
    if (!requester) throw new UnauthorizedException("Sessão inválida");

    const ok = await verify(requester.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException("Senha atual incorreta");

    const email = input.email.trim().toLowerCase();
    const taken = await db.user.findUnique({ where: { email } });
    if (taken) throw new ConflictException("Já existe uma conta com este e-mail");

    let provisional: string | undefined;
    let password = input.password;

    if (!password) {
      provisional = generateProvisionalPassword();
      password = provisional;
    } else {
      const problem = passwordProblem(password);
      if (problem) throw new BadRequestException(problem);
    }

    const created = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name.trim(),
          email,
          passwordHash: await hash(password),
          role: input.role,
          status: "ACTIVE",
          mustChangePassword: true,
        },
      });

      if (input.role === "INSTRUCTOR") {
        await tx.instructor.create({
          data: { userId: user.id, name: input.name.trim() },
        });
      }

      return user;
    });

    return { id: created.id, ...(provisional ? { provisionalPassword: provisional } : {}) };
  }

  async listUsers(role?: Role) {
    const db = this.requireDb();

    return db.user.findMany({
      ...(role ? { where: { role } } : {}),
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        mustChangePassword: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  }

  async me(userId: string): Promise<AuthUser> {
    const db = this.requireDb();
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      throw new UnauthorizedException("Sessão inválida");
    }

    return this.toAuthUser(user);
  }

  /** Primeiro acesso e redefinicao de senha pelo admin usam o mesmo fluxo. */
  async firstAccess(token: string, password: string): Promise<void> {
    const db = this.requireDb();

    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new BadRequestException("A senha precisa ter pelo menos uma letra e um número");
    }

    const record = await db.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });

    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new GoneException("Link expirado ou já utilizado");
    }

    const passwordHash = await hash(password);

    await db.$transaction([
      db.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          mustChangePassword: false,
          status: "ACTIVE",
          failedAttempts: 0,
          authVersion: { increment: 1 },
        },
      }),
      db.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      db.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  /** Gera o link de primeiro acesso. O admin ve o link uma unica vez. */
  async createPasswordLink(userId: string): Promise<{ url: string; expiresAt: Date }> {
    const db = this.requireDb();

    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException("Usuário não encontrado");
    }

    const token = generateToken();
    const expiresAt = new Date(Date.now() + FIRST_ACCESS_HOURS * 60 * 60 * 1000);

    await db.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        purpose: "FIRST_ACCESS",
        expiresAt,
      },
    });

    const base = process.env.APP_PUBLIC_URL ?? "http://localhost:5173";

    return { url: `${base}/primeiro-acesso?token=${token}`, expiresAt };
  }
}
