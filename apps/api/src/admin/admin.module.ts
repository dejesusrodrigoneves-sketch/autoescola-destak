import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { PaymentsModule } from "../payments/payments.module";
import { AdminCarouselController } from "./carousel/carousel.controller";
import { AdminCarouselService } from "./carousel/carousel.service";
import { AdminOverviewController } from "./overview/overview.controller";
import { AdminOverviewService } from "./overview/overview.service";
import { AdminReportsController } from "./reports/reports.controller";
import { AdminReportsService } from "./reports/reports.service";
import { AuditModule } from "./audit.module";
import { AdminChargesController } from "./charges/charges.controller";
import { AdminChargesService } from "./charges/charges.service";
import { AdminContentController } from "./content/content.controller";
import { AdminContentService } from "./content/content.service";
import { AdminLessonsController } from "./lessons/lessons.controller";
import { AdminLessonsService } from "./lessons/lessons.service";
import { AdminPlansController } from "./plans/plans.controller";
import { AdminPlansService } from "./plans/plans.service";
import { AdminSettingsController } from "./settings/settings.controller";
import { AdminStudentsController } from "./students/students.controller";
import { AdminStudentsService } from "./students/students.service";
import { AdminUsersController } from "./users.controller";

@Module({
  imports: [AuthModule, NotificationsModule, AuditModule, PaymentsModule],
  controllers: [
    AdminUsersController,
    AdminPlansController,
    AdminContentController,
    AdminSettingsController,
    AdminStudentsController,
    AdminLessonsController,
    AdminChargesController,
    AdminCarouselController,
    AdminReportsController,
    AdminOverviewController,
  ],
  providers: [
    AdminPlansService,
    AdminContentService,
    AdminStudentsService,
    AdminLessonsService,
    AdminChargesService,
    AdminCarouselService,
    AdminReportsService,
    AdminOverviewService,
  ],
})
export class AdminModule {}
