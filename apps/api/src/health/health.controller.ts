import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import { PrismaService, type DatabaseStatus } from "../prisma/prisma.service";

export interface HealthResponse {
  status: "ok" | "degraded";
  db: DatabaseStatus;
  uptimeSeconds: number;
}

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const db = await this.prisma.check();

    // Schema desatualizado faz as rotas quebrarem com 500: avisa aqui antes.
    const schemaOk = db === "ok" ? await this.prisma.schemaReady() : db !== "error";
    const effectiveDb: DatabaseStatus = db === "ok" && !schemaOk ? "schema-outdated" : db;

    // "skip" = banco nao configurado: aceito so em desenvolvimento. Em
    // producao, saude exige banco respondendo (spec, Pacote B).
    const healthy =
      process.env.NODE_ENV === "production"
        ? effectiveDb === "ok"
        : effectiveDb !== "error" && effectiveDb !== "schema-outdated";
    res.status(healthy ? 200 : 503);

    return {
      status: healthy ? "ok" : "degraded",
      db: effectiveDb,
      uptimeSeconds: Math.round(process.uptime()),
    };
  }
}
