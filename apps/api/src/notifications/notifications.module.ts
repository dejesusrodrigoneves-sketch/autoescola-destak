import { Module } from "@nestjs/common";
import { AuditModule } from "../admin/audit.module";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { WhatsappController } from "./whatsapp.controller";

@Module({
  imports: [AuditModule],
  controllers: [NotificationsController, WhatsappController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
