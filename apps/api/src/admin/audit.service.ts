import { Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export type AuditInput = {
  actorUserId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
};

/**
 * Trilha de auditoria das acoes do admin (spec, 15.2).
 * Nunca derruba a acao principal: falha de auditoria vira log de erro.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditInput): Promise<void> {
    const db = this.prisma.db;
    if (!db) return;

    try {
      await db.auditLog.create({
        data: {
          actorUserId: input.actorUserId,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId ?? null,
          ip: input.ip ?? null,
          // Com exactOptionalPropertyTypes, `undefined` explicito nao e aceito
          // pelo tipo gerado do Prisma: omitir a chave e o caminho valido.
          ...(input.before === undefined
            ? {}
            : { before: input.before as Prisma.InputJsonValue }),
          ...(input.after === undefined
            ? {}
            : { after: input.after as Prisma.InputJsonValue }),
        },
      });
    } catch {
      this.logger.error(`Falha ao registrar auditoria: ${input.action} em ${input.entity}`);
    }
  }
}
