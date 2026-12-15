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
  private schemaProbe: { at: number; ok: boolean } | null = null;

  async onModuleInit(): Promise<void> {
    if (!process.env.DATABASE_URL) {
      this.logger.warn("DATABASE_URL ausente: API sobe sem banco e usa conteudo padrao.");
      return;
    }

    try {
      this.client = new PrismaClient();
      await this.client.$connect();
      this.logger.log("Banco conectado.");

      // Decisão de boot (plano 2026-12-14): subir NÃO-pronto em vez de falhar
      // rápido — a API já serve conteúdo público sem banco; o health sinaliza
      // schema-outdated e as rotas de pagamento respondem 503 limpas até corrigir.
      if (this.client && !(await this.schemaReady())) {
        this.logger.error(
          "Schema do banco/Prisma Client desatualizado: rode 'pnpm --filter @destak/api exec prisma migrate deploy', rode 'prisma generate' e reinicie a API. Rotas de pagamento falham até lá.",
        );
      }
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
   * Prova de que o schema esperado existe — sondagem TIPADA (canário):
   * `charge.findFirst({ select: { consentWhatsapp: true } })` valida as colunas
   * da migration mais recente E os metadados do client gerado. Um Prisma Client
   * velho lança PrismaClientValidationError mesmo com o banco atualizado —
   * exatamente o drift que a sondagem antiga ($queryRaw) não via.
   * Cache de 30s: o health consulta a cada probe sem bater no banco sempre.
   */
  async schemaReady(): Promise<boolean> {
    if (!process.env.DATABASE_URL) return true;
    if (!this.client) return false;

    const cached = this.schemaProbe;
    if (cached && Date.now() - cached.at < 30_000) return cached.ok;

    try {
      await this.client.charge.findFirst({ select: { consentWhatsapp: true }, take: 1 });
      this.schemaProbe = { at: Date.now(), ok: true };
      return true;
    } catch {
      this.schemaProbe = { at: Date.now(), ok: false };
      return false;
    }
  }
}
