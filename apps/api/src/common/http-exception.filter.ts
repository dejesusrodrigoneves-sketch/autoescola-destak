import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Request, Response } from "express";
import { AsaasError } from "../payments/asaas.client";
import { PAYMENT_START_UNAVAILABLE_MESSAGE } from "../payments/asaas-errors";
import { REQUEST_ID_HEADER } from "./request-id.middleware";

type ErrorBody = {
  statusCode: number;
  message: string | string[];
  error: string;
  requestId: string | null;
};

/**
 * Todas as respostas de erro carregam requestId para correlar com logs.
 * Erros inesperados nunca vazam mensagem interna nem stack para o cliente.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { requestId?: string }>();

    const requestId =
      request.requestId ??
      (typeof response.getHeader(REQUEST_ID_HEADER) === "string"
        ? (response.getHeader(REQUEST_ID_HEADER) as string)
        : null);

    // Nunca reescrever uma resposta já enviada: registra (método/rota/nome do
    // erro) e encerra com segurança para não pendurar o socket nem mascarar
    // a resposta original.
    if (response.headersSent) {
      this.logger.error(
        `Resposta já enviada ${request.method} ${request.originalUrl ?? request.url} [${requestId ?? "sem-id"}]: ${exception instanceof Error ? exception.name : String(exception)}`,
      );
      if (!response.writableEnded) response.end();
      return;
    }

    const isHttp = exception instanceof HttpException;
    // Rede de segurança: um AsaasError que escape de qualquer rota vira 503
    // amigável (os catches específicos do checkout têm precedência por rodar antes).
    const isGateway = exception instanceof AsaasError;
    const status = isHttp ? exception.getStatus() : isGateway ? 503 : 500;

    const payload = isHttp ? exception.getResponse() : undefined;
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? (payload as { message: string | string[] }).message
        : isHttp
          ? exception.message
          : isGateway
            ? PAYMENT_START_UNAVAILABLE_MESSAGE
            : "Internal server error";
    const error =
      typeof payload === "object" && payload !== null && "error" in payload
        ? String((payload as { error: unknown }).error)
        : isHttp
          ? exception.name
          : isGateway
            ? "Service Unavailable"
            : "Internal Server Error";

    if (!isHttp) {
      this.logger.error(
        `Erro inesperado ${request.method} ${request.originalUrl ?? request.url} [${requestId ?? "sem-id"}]: ${exception instanceof Error ? exception.stack ?? exception.message : String(exception)}`,
      );
    }

    const body: ErrorBody = { statusCode: status, message, error, requestId };
    response.status(status).json(body);
  }
}
