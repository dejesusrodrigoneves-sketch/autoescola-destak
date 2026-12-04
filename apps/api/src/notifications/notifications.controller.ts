import { Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { NotificationsService } from "./notifications.service";

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get("notifications")
  list() {
    return this.notifications.list();
  }

  @Get("whatsapp/status")
  status() {
    return this.notifications.connectionStatus();
  }

  @Post("notifications/:id/retry")
  retry(@Param("id") id: string) {
    return this.notifications.retry(id).then(() => ({ ok: true }));
  }

  @Post("notifications/flush")
  flush(@CurrentUser() _user: AuthenticatedUser) {
    return this.notifications.processPending().then((sent) => ({ sent }));
  }
}
