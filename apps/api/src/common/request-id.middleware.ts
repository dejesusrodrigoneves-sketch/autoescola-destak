import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const REQUEST_ID_HEADER = "x-request-id";

const MAX_ID_LENGTH = 64;

/**
 * Coloca um id de correlacao em toda requisicao/resposta.
 * Reutiliza um x-request-id recebido valido; gera UUID quando ausente/invalido.
 */
export function requestIdMiddleware(request: Request, response: Response, next: NextFunction): void {
  const incoming = request.headers[REQUEST_ID_HEADER];
  const id =
    typeof incoming === "string" && incoming.trim().length > 0 && incoming.length <= MAX_ID_LENGTH
      ? incoming.trim()
      : randomUUID();

  (request as Request & { requestId?: string }).requestId = id;
  response.setHeader(REQUEST_ID_HEADER, id);
  next();
}
