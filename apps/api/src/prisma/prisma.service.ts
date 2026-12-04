import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

export type DatabaseStatus = "ok" | "error" | "skip" | "schema-outdated";

/**
 * Cliente Prisma com conexao preguicosa.
 *
 * A API precisa subir mesmo sem banco configurado (fase 0 e 1, e ambientes de
 * preview). Sem DATABASE_URL, ou se a conexao falhar, os endpoints publicos
 * devolvem o conteudo padrao em vez de derrubar o processo.
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private client: PrismaClient | null = null;

  async onModuleInit(): Promise<void> {
    if (!process.env.DATABASE_URL) {
      this.logger.warn("DATABASE_URL ausente: API sobe sem banco e usa conteudo padrao.");
      return;
    }

    try {
      this.client = new PrismaClient();
      await this.client.$connect();
      this.logger.log("Banco conectado.");
    } catch {
      this.logger.error("Falha ao conectar no banco. A API segue com conteudo padrao.");
      this.client = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.$disconnect();
    }
  }

  get db(): PrismaClient | null {
    return this.client;
  }

  async check(): Promise<DatabaseStatus> {
    if (!process.env.DATABASE_URL) return "skip";
    if (!this.client) return "error";

    try {
      await this.client.$queryRaw`SELECT 1`;
      return "ok";
    } catch {
      return "error";
    }
  }

  /**
   * Prova leve de que o schema esperado existe: consulta uma coluna adicionada
   * pela ultima migration. Se faltar, o banco esta desatualizado e as rotas vao
   * dar 500 — o health precisa avisar (schema-outdated) em vez de parecer ok.
   */
  async schemaReady(): Promise<boolean> {
    if (!process.env.DATABASE_URL) return true;
    if (!this.client) return false;

    try {
      await this.client.$queryRaw`SELECT "authVersion" FROM "User" LIMIT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
