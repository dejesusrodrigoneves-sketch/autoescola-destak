import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import type { PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { WebhookService } from "./webhook.service";

const LEASE_MS = 120_000; // 2 min: PROCESSING mais antigo pode ser retomado
const MAX_ATTEMPTS = 8;
const BATCH_SIZE = 25;

/**
 * Reprocessa eventos FAILED com retry vencido e leases PROCESSING expirados.
 *
 * A aquisicao e condicional (updateMany com o estado anterior): worker x
 * entrega simultanea tem um unico vencedor. UNMATCHED nunca entra — exige
 * conciliacao manual. Nenhuma operacao nova no gateway e criada aqui.
 */
@Injectable()
export class WebhookRetryService {
  private readonly logger = new Logger(WebhookRetryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly webhook: WebhookService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  async flushDue(now: Date = new Date()): Promise<number> {
    const db = this.db();
    const staleBefore = new Date(now.getTime() - LEASE_MS);

    const candidates = await db.webhookEvent.findMany({
      where: {
        OR: [
          { status: "FAILED", nextRetryAt: { lte: now }, attempts: { lt: MAX_ATTEMPTS } },
          { status: "PROCESSING", processingAt: { lt: staleBefore } },
        ],
      },
      select: { eventId: true, status: true, processingAt: true },
      orderBy: { receivedAt: "asc" },
      take: BATCH_SIZE,
    });

    let claimed = 0;

    for (const candidate of candidates) {
      const claim = await db.webhookEvent.updateMany({
        where:
          candidate.status === "FAILED"
            ? { eventId: candidate.eventId, status: "FAILED" }
            : {
                eventId: candidate.eventId,
                status: "PROCESSING",
                processingAt: candidate.processingAt,
              },
        data: { status: "PROCESSING", processingAt: now },
      });

      // Outro worker/entrega venceu a corrida: este evento nao e mais nosso.
      if (claim.count !== 1) continue;

      try {
        await this.webhook.processExisting(candidate.eventId);
        claimed += 1;
      } catch (error) {
        // processExisting ja devolveu o evento para FAILED com backoff.
        this.logger.warn(
          `Retry de ${candidate.eventId} falhou: ${error instanceof Error ? error.name : "Error"}`,
        );
      }
    }

    return claimed;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async cron(): Promise<void> {
    try {
      await this.flushDue();
    } catch (error) {
      this.logger.error(
        `Worker de webhook falhou: ${error instanceof Error ? error.name : "Error"}`,
      );
    }
  }
}
