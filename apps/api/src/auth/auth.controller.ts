import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { AuthService, type RequestMeta } from "./auth.service";
import { refreshCookieOptions } from "../config/env";
import { assertCsrf } from "./csrf";
import { CurrentUser } from "./decorators/current-user.decorator";
import { AllowProvisional } from "./decorators/allow-provisional.decorator";
import { ChangePasswordDto, FirstAccessDto, LoginDto } from "./dto/auth.dto";
import { JwtAuthGuard, type AuthenticatedUser } from "./guards/jwt-auth.guard";

const REFRESH_COOKIE = "destak_refresh";
const REFRESH_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function metaFrom(request: Request): RequestMeta {
  return {
    ip: request.ip ?? null,
    userAgent: request.headers["user-agent"] ?? null,
  };
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private setRefreshCookie(response: Response, token: string): void {
    response.cookie(REFRESH_COOKIE, token, {
      ...refreshCookieOptions(process.env),
      maxAge: REFRESH_MAX_AGE_MS,
    });
  }

  private clearRefreshCookie(response: Response): void {
    response.clearCookie(REFRESH_COOKIE, refreshCookieOptions(process.env));
  }

  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(dto.email, dto.password, metaFrom(request));
    this.setRefreshCookie(response, result.refreshToken);

    return { accessToken: result.accessToken, user: result.user };
  }

  @Post("refresh")
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    assertCsrf(request);

    const raw = (request.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];

    // Sem cookie nao ha sessao: 204 evita 401 vermelho no console de visitante
    // anonimo. Com cookie invalido/expirado, rotate segue 401 de proposito.
    if (!raw) {
      response.status(204);
      return;
    }

    const result = await this.auth.rotate(raw, metaFrom(request));
    this.setRefreshCookie(response, result.refreshToken);

    return { accessToken: result.accessToken, user: result.user };
  }

  @Post("logout")
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    assertCsrf(request);

    const raw = (request.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    await this.auth.logout(raw);
    this.clearRefreshCookie(response);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @AllowProvisional()
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.id);
  }

  @Post("first-access")
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async firstAccess(@Body() dto: FirstAccessDto) {
    await this.auth.firstAccess(dto.token, dto.password);
  }

  /** Troca a propria senha. Nao pede a antiga: a sessao prova quem e. */
  @Post("change-password")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  @AllowProvisional()
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.auth.changePassword(user.id, dto.newPassword);
  }
}
