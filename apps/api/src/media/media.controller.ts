import {
  BadRequestException,
  Controller,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Request } from "express";
import { memoryStorage } from "multer";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { AuditService } from "../admin/audit.service";
import { MediaStorageService } from "./media-storage.service";

const MAX_FILE_BYTES = 50 * 1024 * 1024;

@Controller("admin/media")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class MediaController {
  constructor(
    private readonly storage: MediaStorageService,
    private readonly audit: AuditService,
  ) {}

  @Post()
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: MAX_FILE_BYTES },
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    if (!file) {
      throw new BadRequestException("Envie o arquivo no campo `file`");
    }

    const result = await this.storage.upload(file.buffer, file.originalname);

    await this.audit.record({
      actorUserId: user.id,
      action: "MEDIA_UPLOADED",
      entity: "Media",
      entityId: result.path,
      after: {
        url: result.url,
        contentType: result.contentType,
        size: result.size,
        originalSize: result.originalSize,
      },
      ip: request.ip ?? null,
    });

    return result;
  }
}
