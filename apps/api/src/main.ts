import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { allowedOrigins } from "./config/origins";
import { validateRuntimeEnv } from "./config/env";
import { HttpExceptionFilter } from "./common/http-exception.filter";
import { requestIdMiddleware } from "./common/request-id.middleware";

async function bootstrap(): Promise<void> {
  // Producao nao sobe com segredo fraco, URL local ou credencial sandbox.
  validateRuntimeEnv(process.env);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Atras do proxy da Railway: IP real no rate limit.
  app.set("trust proxy", 1);
  // Id de correlacao em toda requisicao/resposta, antes do helmet.
  app.use(requestIdMiddleware);
  // A API e consumida de outra origem (site em outra porta/dominio). O padrao
  // do helmet (same-origin) bloquearia o JSON no navegador.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );
  app.use(cookieParser());

  const origins = allowedOrigins();

  app.enableCors({
    origin: origins.length > 0 ? origins : false,
    credentials: true,
  });

  // Prefixo da API. /health fica fora: e o alvo do healthcheck da hospedagem.
  app.setGlobalPrefix("api/v1", { exclude: ["health"] });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, "0.0.0.0");
}

void bootstrap();
