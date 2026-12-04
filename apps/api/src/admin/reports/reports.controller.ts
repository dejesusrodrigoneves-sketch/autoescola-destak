import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { AdminReportsService } from "./reports.service";

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminReportsController {
  constructor(private readonly reports: AdminReportsService) {}

  @Get("students/:id")
  studentDetail(@Param("id") id: string) {
    return this.reports.studentDetail(id);
  }

  @Get("reports/students/:id/progress")
  progress(
    @Param("id") id: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.reports.progress(id, from, to);
  }

  @Get("reports/weekly-study")
  weeklyStudy(
    @Query("studentId") studentId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.reports.weeklyStudy(studentId, from, to);
  }
}
