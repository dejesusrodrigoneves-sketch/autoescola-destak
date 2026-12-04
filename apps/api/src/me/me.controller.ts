import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { MeService } from "./me.service";

@Controller("me")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("STUDENT")
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get("summary")
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.me.summary(user.id);
  }

  @Get("lessons")
  lessons(@CurrentUser() user: AuthenticatedUser) {
    return this.me.lessons(user.id);
  }

  @Get("charges")
  charges(@CurrentUser() user: AuthenticatedUser) {
    return this.me.charges(user.id);
  }
}
