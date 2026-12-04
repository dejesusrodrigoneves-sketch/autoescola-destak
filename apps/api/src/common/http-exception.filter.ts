import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Request, Response } from "express";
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

    const isHttp = exception instanceof HttpException;
    const status = isHttp ? exception.getStatus() : 500;

    const payload = isHttp ? exception.getResponse() : undefined;
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? (payload as { message: string | string[] }).message
        : isHttp
          ? exception.message
          : "Internal server error";
    const error =
      typeof payload === "object" && payload !== null && "error" in payload
        ? String((payload as { error: unknown }).error)
        : isHttp
          ? exception.name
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
