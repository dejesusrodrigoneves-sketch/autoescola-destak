import { ForbiddenException } from "@nestjs/common";
import type { Request } from "express";
import { allowedOrigins } from "../config/origins";

/**
 * Protecao de CSRF para rotas que usam o cookie de sessao.
 *
 * O cookie e SameSite=Strict, mas isso nao basta sozinho: exigimos um cabecalho
 * proprio (que um formulario de outro site nao consegue enviar) e conferimos a
 * origem contra a lista de CORS.
 */
export function assertCsrf(request: Request): void {
  const allowed = allowedOrigins();

  const origin = request.headers.origin;

  if (!origin || !allowed.includes(origin)) {
    throw new ForbiddenException("Origem não permitida");
  }

  if (request.headers["x-destak-csrf"] !== "1") {
    throw new ForbiddenException("Requisição sem cabeçalho anti-CSRF");
  }
}
