import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { IsOptional, IsString, Length } from "class-validator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { CreateChargeDto } from "./charges.dto";
import { AdminChargesService } from "./charges.service";

class MarkPaidDto {
  @IsOptional()
  @IsString()
  @Length(3, 200)
  note?: string;
}

class ReasonDto {
  @IsString()
  @Length(10, 300, { message: "O motivo deve ter de 10 a 300 caracteres" })
  reason!: string;
}

@Controller("admin/charges")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminChargesController {
  constructor(private readonly charges: AdminChargesService) {}

  @Get()
  list() {
    return this.charges.list();
  }

  @Post()
  create(
    @Body() dto: CreateChargeDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.charges.create(dto, user.id, request.ip ?? null);
  }

  @Post(":id/mark-paid")
  markPaid(
    @Param("id") id: string,
    @Body() dto: MarkPaidDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.charges.markPaid(id, dto.note, user.id, request.ip ?? null);
  }

  @Post(":id/cancel")
  cancel(
    @Param("id") id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.charges.cancel(id, dto.reason, user.id, request.ip ?? null);
  }

  @Get(":id/refund-preview")
  refundPreview(@Param("id") id: string) {
    return this.charges.refundPreview(id);
  }

  @Post(":id/refund")
  refund(
    @Param("id") id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.charges.refund(id, { reason: dto.reason }, user.id, request.ip ?? null);
  }
}
