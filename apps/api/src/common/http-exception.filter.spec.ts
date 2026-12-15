/**
 * Contrato do HttpExceptionFilter (plano 2026-12-14 — Task 3):
 * caminho normal preservado; resposta já enviada nunca é reescrita (log +
 * encerramento seguro); AsaasError escapado → 503 amigável (rede da Task 2).
 */
import { Logger } from "@nestjs/common";
import { AsaasError } from "../payments/asaas.client";
import { PAYMENT_START_UNAVAILABLE_MESSAGE } from "../payments/asaas-errors";
import { HttpExceptionFilter } from "./http-exception.filter";

function makeHost(headersSent: boolean, writableEnded = false) {
  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    end: jest.fn(),
    headersSent,
    writableEnded,
    getHeader: jest.fn(() => null),
  };
  const request = { method: "GET", url: "/x", requestId: "req-1" };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  };
  return { response, host };
}

describe("HttpExceptionFilter", () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it("caminho normal: responde 500 com envelope de erro", () => {
    const { response, host } = makeHost(false);
    new HttpExceptionFilter().catch(new Error("boom"), host as never);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        message: "Internal server error",
        error: "Internal Server Error",
        requestId: "req-1",
      }),
    );
  });

  it("headers já enviados: não escreve de novo, encerra a resposta e registra o erro", () => {
    const { response, host } = makeHost(true, false);
    new HttpExceptionFilter().catch(new Error("boom"), host as never);

    expect(response.status).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
    expect(response.end).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain("Resposta já enviada");
  });

  it("headers já enviados e resposta terminada: não chama end de novo", () => {
    const { response, host } = makeHost(true, true);
    new HttpExceptionFilter().catch(new Error("boom"), host as never);

    expect(response.end).not.toHaveBeenCalled();
  });

  it("AsaasError escapado: 503 com a mensagem amigável", () => {
    const { response, host } = makeHost(false);
    new HttpExceptionFilter().catch(
      new AsaasError(400, "Não há nenhum domínio configurado em sua conta. Cadastre um site em Minha Conta na aba Informações.", null),
      host as never,
    );

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 503, message: PAYMENT_START_UNAVAILABLE_MESSAGE }),
    );
  });
});
