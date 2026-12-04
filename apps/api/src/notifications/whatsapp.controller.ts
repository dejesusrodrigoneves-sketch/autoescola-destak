import {
  BadRequestException,
  ConflictException,
  Controller,
  Delete,
  Get,
  Post,
  Body,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsOptional, IsString, Length, Matches } from "class-validator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { AuditService } from "../admin/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient, normalizePhoneBR } from "./evolution.client";
import { NotificationsService } from "./notifications.service";
import type { Request } from "express";
import { Req } from "@nestjs/common";

class CreateInstanceDto {
  @IsString()
  @Length(3, 40)
  @Matches(/^[a-zA-Z0-9_-]+$/, { message: "Nome da instância: só letras, números, traço e _" })
  instanceName!: string;

  @IsOptional()
  @IsString()
  number?: string;
}

/**
 * Gerenciamento da conexao WhatsApp (Evolution API) — SOMENTE ADMIN.
 * Regra de instancia unica: se a instancia ja existe na Evolution, a criacao
 * responde 409 e o frontend mostra apenas status/QR, nunca o formulario.
 */
@Controller("admin/whatsapp")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class WhatsappController {
  private readonly evolution = new EvolutionClient();

  constructor(
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async savedInstanceName(): Promise<string | null> {
    const db = this.prisma.db;
    if (!db) return null;
    const row = await db.siteSetting.findUnique({ where: { key: "evolution.instance" } });
    return typeof row?.value === "string" && row.value.trim() ? row.value : null;
  }

  private async setSetting(key: string, value: string): Promise<void> {
    const db = this.prisma.db;
    if (!db) return;
    await db.siteSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  /** Estado atual: se a instancia salva existe na Evolution e qual o estado. */
  @Get("status")
  async status() {
    const saved = await this.savedInstanceName();
    const instanceName = saved ?? this.evolution.instance;

    if (!this.evolution.isConfigured()) {
      return { configured: false, simulated: true, instanceName, exists: false, state: null };
    }

    const exists = await this.evolution.instanceExists(instanceName);
    if (!exists) {
      return { configured: true, instanceName, exists: false, state: null };
    }

    const state = await this.evolution.connectionState(instanceName);
    return { configured: true, instanceName, exists: true, state: state.state };
  }

  /** Cria a instancia unica. 409 se ja existe. */
  @Post("instance")
  async createInstance(
    @Body() dto: CreateInstanceDto,
    @Req() request: Request,
  ) {
    if (!this.evolution.isConfigured()) {
      throw new BadRequestException("Evolution API não configurada (EVOLUTION_* vazias)");
    }

    const exists = await this.evolution.instanceExists(dto.instanceName);
    if (exists) {
      throw new ConflictException(
        `A instância "${dto.instanceName}" já existe. Use o QR de conexão ou refaça a conexão.`,
      );
    }

    let number: string | undefined;
    if (dto.number) {
      const normalized = normalizePhoneBR(dto.number);
      if (!normalized) {
        throw new BadRequestException("Número inválido. Use DDD + número (o código 55 entra sozinho)");
      }
      number = normalized;
    }

    await this.evolution.createInstance(dto.instanceName, number);

    await this.setSetting("evolution.instance", dto.instanceName);
    if (number) await this.setSetting("school.whatsapp", number);

    // o servico passa a usar essa instancia imediatamente
    this.evolution.setInstanceName(dto.instanceName);
    this.notifications.useInstance(dto.instanceName);

    await this.audit.record({
      actorUserId: null,
      action: "WHATSAPP_INSTANCE_CREATED",
      entity: "EvolutionInstance",
      entityId: dto.instanceName,
      after: { instanceName: dto.instanceName, number: number ?? null },
      ip: request.ip ?? null,
    });

    return { ok: true, instanceName: dto.instanceName };
  }

  /** QR/pairing code da instancia. Se ja esta open, so devolve o estado. */
  @Get("qrcode")
  async qrcode(@Query("instance") instance?: string) {
    const saved = await this.savedInstanceName();
    const instanceName = instance ?? saved ?? this.evolution.instance;

    if (!(await this.evolution.instanceExists(instanceName))) {
      throw new BadRequestException("Instância ainda não foi criada");
    }

    return this.evolution.qrCode(instanceName);
  }

  /** Apaga e recria a MESMA instancia (continua sendo uma unica), com QR novo. */
  @Post("reconnect")
  async reconnect(@Req() request: Request) {
    const saved = await this.savedInstanceName();
    const instanceName = saved ?? this.evolution.instance;

    if (await this.evolution.instanceExists(instanceName)) {
      await this.evolution.deleteInstance(instanceName).catch(() => undefined);
    }

    await this.evolution.createInstance(instanceName);

    await this.audit.record({
      actorUserId: null,
      action: "WHATSAPP_INSTANCE_RECREATED",
      entity: "EvolutionInstance",
      entityId: instanceName,
      ip: request.ip ?? null,
    });

    return this.evolution.qrCode(instanceName);
  }

  /** Logout + delete da instancia. */
  @Delete("instance")
  async remove(@Req() request: Request) {
    const saved = await this.savedInstanceName();
    const instanceName = saved ?? this.evolution.instance;

    if (await this.evolution.instanceExists(instanceName)) {
      await this.evolution.deleteInstance(instanceName);
    }

    await this.audit.record({
      actorUserId: null,
      action: "WHATSAPP_INSTANCE_DELETED",
      entity: "EvolutionInstance",
      entityId: instanceName,
      ip: request.ip ?? null,
    });

    return { ok: true };
  }
}
