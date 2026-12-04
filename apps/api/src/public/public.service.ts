import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  contentDefaults,
  publicSettingKeys,
  settingsDefaults,
  type PublicSettingKey,
} from "./defaults";

export type PublicPlan = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  priceCents: number;
  maxInstallments: number;
  includes: string[];
  highlight: boolean;
};

export type PublicContent = Record<string, string>;
export type PublicSettings = Record<PublicSettingKey, string | null>;

@Injectable()
export class PublicService {
  private readonly logger = new Logger(PublicService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Blocos de texto publicados. Sem banco, devolve o padrao. */
  async getContent(): Promise<PublicContent> {
    const db = this.prisma.db;
    if (!db) return { ...contentDefaults };

    try {
      const rows = await db.siteContent.findMany({
        select: { key: true, value: true },
      });

      const merged: PublicContent = { ...contentDefaults };
      for (const row of rows) {
        merged[row.key] = row.value;
      }
      return merged;
    } catch {
      this.logger.warn("Falha ao ler conteudo; devolvendo padrao.");
      return { ...contentDefaults };
    }
  }

  /**
   * Planos ativos. Devolve lista vazia quando nao ha plano cadastrado — a UI
   * mostra estado vazio. Nunca inventa preco.
   */
  async getPlans(): Promise<PublicPlan[]> {
    const db = this.prisma.db;
    if (!db) return [];

    try {
      const plans = await db.plan.findMany({
        where: { active: true },
        orderBy: [{ order: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          category: true,
          description: true,
          priceCents: true,
          maxInstallments: true,
          includes: true,
        },
      });

      return plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        category: plan.category,
        description: plan.description,
        priceCents: plan.priceCents,
        maxInstallments: plan.maxInstallments,
        includes: plan.includes,
        highlight: false,
      }));
    } catch {
      this.logger.warn("Falha ao ler planos; devolvendo lista vazia.");
      return [];
    }
  }

  /** Somente as chaves publicas; o resto das configuracoes nunca sai daqui. */
  async getSettings(): Promise<PublicSettings> {
    const merged: PublicSettings = { ...settingsDefaults };
    const db = this.prisma.db;
    if (!db) return merged;

    try {
      const rows = await db.siteSetting.findMany({
        where: { key: { in: [...publicSettingKeys] } },
        select: { key: true, value: true },
      });

      for (const row of rows) {
        if (typeof row.value === "string" || row.value === null) {
          merged[row.key as PublicSettingKey] = row.value as string | null;
        }
      }
      return merged;
    } catch {
      this.logger.warn("Falha ao ler configuracoes; devolvendo padrao.");
      return merged;
    }
  }
}
