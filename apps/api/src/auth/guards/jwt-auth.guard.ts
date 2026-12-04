import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { PrismaService } from "../../prisma/prisma.service";
import { ALLOW_PROVISIONAL_KEY } from "../decorators/allow-provisional.decorator";

export type AuthenticatedUser = { id: string; role: string; mustChangePassword: boolean };

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

type JwtPayload = { sub: string; role: string; ver?: number };

/**
 * A assinatura do JWT e so o começo: papel, status e versao sao conferidos no
 * banco a cada requisicao. Conta bloqueada ou com papel trocado perde acesso ja
 * na proxima chamada; troca de senha incrementa authVersion e mata tokens.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
      throw new UnauthorizedException("Sessão ausente");
    }

    let payload: JwtPayload;

    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(header.slice(7));
    } catch {
      throw new UnauthorizedException("Sessão inválida ou expirada");
    }

    // Tokens anteriores ao versionamento sao rejeitados uma unica vez (relogin).
    if (typeof payload.ver !== "number") {
      throw new UnauthorizedException("Sessão desatualizada. Entre novamente.");
    }

    const db = this.prisma.db;
    if (!db) throw new UnauthorizedException("Sessão inválida");

    const user = await db.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        status: true,
        mustChangePassword: true,
        authVersion: true,
      },
    });

    if (!user) throw new UnauthorizedException("Sessão inválida");

    if (user.authVersion !== payload.ver) {
      throw new UnauthorizedException("Sessão encerrada. Entre novamente.");
    }

    if (user.status !== "ACTIVE") {
      throw new ForbiddenException("Conta inativa. Fale com a autoescola.");
    }

    if (user.role !== payload.role) {
      throw new ForbiddenException("Seu acesso mudou. Entre novamente.");
    }

    if (user.mustChangePassword) {
      const allowProvisional = this.reflector.getAllAndOverride<boolean>(
        ALLOW_PROVISIONAL_KEY,
        [context.getHandler(), context.getClass()],
      );

      if (!allowProvisional) {
        throw new ForbiddenException("Defina uma nova senha para continuar.");
      }
    }

    request.user = {
      id: user.id,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    };

    return true;
  }
}
