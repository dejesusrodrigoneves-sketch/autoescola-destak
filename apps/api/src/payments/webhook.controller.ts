import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { WebhookService } from "./webhook.service";

@Controller("webhooks")
export class WebhookController {
  constructor(private readonly webhook: WebhookService) {}

  @Post("asaas")
  @HttpCode(200)
  async asaas(
    @Headers("asaas-access-token") token: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!this.webhook.isTokenValid(token)) {
      // 401 sem gravar nada: token errado nao pode virar evento.
      response.status(401);
      return { error: "token inválido" };
    }

    return this.webhook.handle(body);
  }
}
