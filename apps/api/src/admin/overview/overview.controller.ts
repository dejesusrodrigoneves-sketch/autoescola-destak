import { Controller, Get, UseGuards } from "@nestjs/common";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { AdminOverviewService } from "./overview.service";

@Controller("admin/overview")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  @Get()
  get() {
    return this.overview.get();
  }
}
