import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { CreatePlanDto, SetPlanStatusDto, UpdatePlanDto } from "./plans.dto";
import { AdminPlansService } from "./plans.service";

@Controller("admin/plans")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminPlansController {
  constructor(private readonly plans: AdminPlansService) {}

  @Get()
  list() {
    return this.plans.list();
  }

  @Post()
  create(
    @Body() dto: CreatePlanDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.plans.create(dto, user.id, request.ip ?? null);
  }

  @Patch(":id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdatePlanDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.plans.update(id, dto, user.id, request.ip ?? null);
  }

  @Patch(":id/status")
  setStatus(
    @Param("id") id: string,
    @Body() dto: SetPlanStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.plans.setStatus(id, dto.active, user.id, request.ip ?? null);
  }

  @Get(":id/history")
  history(@Param("id") id: string) {
    return this.plans.history(id);
  }
}
