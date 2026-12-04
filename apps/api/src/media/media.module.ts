import { Module } from "@nestjs/common";
import { AuditModule } from "../admin/audit.module";
import { MediaController } from "./media.controller";
import { MediaStorageService } from "./media-storage.service";

@Module({
  imports: [AuditModule],
  controllers: [MediaController],
  providers: [MediaStorageService],
})
export class MediaModule {}
