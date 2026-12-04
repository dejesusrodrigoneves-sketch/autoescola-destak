import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { SaveReportsDto, StartLessonDto } from "./instructor.dto";
import { InstructorService } from "./instructor.service";

@Controller("instructor")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("INSTRUCTOR")
export class InstructorController {
  constructor(private readonly instructor: InstructorService) {}

  @Get("lessons")
  lessons(
    @CurrentUser() user: AuthenticatedUser,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.instructor.lessons(user.id, from, to);
  }

  @Get("students")
  students(@CurrentUser() user: AuthenticatedUser) {
    return this.instructor.availableStudents(user.id);
  }

  @Get("notifications")
  notifications(@CurrentUser() user: AuthenticatedUser) {
    return this.instructor.notifications(user.id);
  }

  @Post("lessons/:id/start")
  start(
    @Param("id") id: string,
    @Body() dto: StartLessonDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.instructor.start(user.id, id, dto.studentIds);
  }

  @Post("lessons/:id/finish")
  finish(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.instructor.finish(user.id, id);
  }

  @Post("lessons/:id/reports")
  reports(
    @Param("id") id: string,
    @Body() dto: SaveReportsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.instructor.saveReports(user.id, id, dto.reports);
  }
}
