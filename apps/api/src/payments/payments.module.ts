import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { CheckoutController } from "./checkout.controller";
import { CheckoutService } from "./checkout.service";
import { PaymentProvisioningService } from "./payment-provisioning.service";
import { WebhookController } from "./webhook.controller";
import { WebhookRetryService } from "./webhook-retry.service";
import { WebhookService } from "./webhook.service";

@Module({
  imports: [NotificationsModule],
  controllers: [CheckoutController, WebhookController],
  providers: [CheckoutService, WebhookService, WebhookRetryService, PaymentProvisioningService],
  exports: [CheckoutService, WebhookService, PaymentProvisioningService],
})
export class PaymentsModule {}
