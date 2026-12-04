import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ScheduleModule } from "@nestjs/schedule";
import { join } from "node:path";
import { AdminModule } from "./admin/admin.module";
import { AuditModule } from "./admin/audit.module";
import { AuthModule } from "./auth/auth.module";
import { HealthModule } from "./health/health.module";
import { InstructorModule } from "./instructor/instructor.module";
import { MeModule } from "./me/me.module";
import { MediaModule } from "./media/media.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { PaymentsModule } from "./payments/payments.module";
import { PrismaModule } from "./prisma/prisma.module";
import { PublicModule } from "./public/public.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Em teste nao carrega .env: evita tentar conectar em banco real.
      ignoreEnvFile: process.env.NODE_ENV === "test",
      // O .env real fica na raiz do monorepo. O arquivo em apps/api/.env existe
      // so para o Prisma CLI. Ordem: raiz primeiro, pacote depois.
      envFilePath: [join(process.cwd(), "../../.env"), join(process.cwd(), ".env")],
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const configured = config.get<string>("JWT_SECRET");

        // Fallback so existe em desenvolvimento/teste. Em producao a ausencia
        // ja aborta o boot em validateRuntimeEnv; nunca assinar com fallback.
        const secret =
          configured ??
          (process.env.NODE_ENV === "production" ? undefined : "dev-only-insecure-secret");

        if (!secret) throw new Error("JWT_SECRET ausente em produção");

        return { secret, signOptions: { expiresIn: "15m" as const } };
      },
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuditModule,
    HealthModule,
    PublicModule,
    AuthModule,
    AdminModule,
    MeModule,
    InstructorModule,
    PaymentsModule,
    NotificationsModule,
    MediaModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
