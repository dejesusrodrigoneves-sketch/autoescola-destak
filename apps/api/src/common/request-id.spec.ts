import { HttpException, HttpStatus, type ArgumentsHost } from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { requestIdMiddleware, REQUEST_ID_HEADER } from "./request-id.middleware";
import { HttpExceptionFilter } from "./http-exception.filter";

type MockRes = Response & { headers: Record<string, string>; statusCode: number; body: unknown };

function mockReqRes(incoming?: string) {
  const headers: Record<string, string> = {};
  if (incoming) headers[REQUEST_ID_HEADER] = incoming;
  const req = { headers } as unknown as Request & { requestId?: string };

  let statusCode = 200;
  let body: unknown = null;
  const res = {
    get headers() {
      return headers;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as MockRes;

  return { req, res };
}

describe("requestIdMiddleware", () => {
  it("gera UUID e coloca no header quando ausente", () => {
    const { req, res } = mockReqRes();
    let called = false;
    requestIdMiddleware(req, res, () => {
      called = true;
    });

    expect(called).toBe(true);
    expect(req.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.getHeader(REQUEST_ID_HEADER)).toBe(req.requestId);
    expect(randomUUID()).not.toBe(req.requestId);
  });

  it("reutiliza o x-request-id recebido quando valido", () => {
    const { req, res } = mockReqRes("req-123");
    requestIdMiddleware(req, res, () => {});
    expect(req.requestId).toBe("req-123");
    expect(res.getHeader(REQUEST_ID_HEADER)).toBe("req-123");
  });

  it("ignora header longo demais e gera outro", () => {
    const { req, res } = mockReqRes("x".repeat(100));
    requestIdMiddleware(req, res, () => {});
    expect(req.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("HttpExceptionFilter", () => {
  function hostWith(req: Request, res: Response): ArgumentsHost {
    return {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    } as unknown as ArgumentsHost;
  }

  it("inclui requestId no corpo de erro HTTP", () => {
    const { req, res } = mockReqRes("req-abc");
    requestIdMiddleware(req, res, () => {});
    const filter = new HttpExceptionFilter();

    filter.catch(
      new HttpException(
        { message: "Sessão inválida", error: "Unauthorized", statusCode: 401 },
        HttpStatus.UNAUTHORIZED,
      ),
      hostWith(req, res),
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({
      statusCode: 401,
      message: "Sessão inválida",
      requestId: "req-abc",
    });
  });

  it("erro inesperado vira 500 genérico, sem stack, com requestId", () => {
    const { req, res } = mockReqRes();
    requestIdMiddleware(req, res, () => {});
    const filter = new HttpExceptionFilter();

    filter.catch(new Error("boom com detalhe interno"), hostWith(req, res));

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({
      statusCode: 500,
      message: "Internal server error",
      requestId: req.requestId,
    });
    expect(JSON.stringify(res.body)).not.toContain("boom");
    expect(JSON.stringify(res.body)).not.toContain("stack");
  });
});
