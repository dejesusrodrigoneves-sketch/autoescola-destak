import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { AttendanceDto, CancelLessonDto, CreateLessonDto } from "./lessons.dto";
import { AdminLessonsService } from "./lessons.service";

@Controller("admin/lessons")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminLessonsController {
  constructor(private readonly lessons: AdminLessonsService) {}

  @Get()
  list(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("instructorId") instructorId?: string,
    @Query("status") status?: string,
  ) {
    return this.lessons.list({ from, to, instructorId, status });
  }

  @Post()
  create(
    @Body() dto: CreateLessonDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.lessons.create(dto, user.id, request.ip ?? null);
  }

  @Post(":id/attendance")
  attendance(
    @Param("id") id: string,
    @Body() dto: AttendanceDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.lessons.attendance(id, dto.status, user.id, request.ip ?? null);
  }

  @Post(":id/cancel")
  cancel(
    @Param("id") id: string,
    @Body() dto: CancelLessonDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.lessons.cancel(id, dto, user.id, request.ip ?? null);
  }
}
