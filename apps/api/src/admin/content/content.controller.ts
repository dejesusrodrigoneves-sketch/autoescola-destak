import { Body, Controller, Get, Param, Patch, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { IsString, Length } from "class-validator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { AdminContentService } from "./content.service";

class UpdateContentDto {
  @IsString()
  @Length(0, 2000, { message: "Texto muito longo" })
  value!: string;
}

@Controller("admin/content")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminContentController {
  constructor(private readonly content: AdminContentService) {}

  @Get()
  list() {
    return this.content.list();
  }

  @Patch(":key")
  update(
    @Param("key") key: string,
    @Body() dto: UpdateContentDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.content.update(key, dto, user.id, request.ip ?? null);
  }

  @Get(":key/revisions")
  revisions(@Param("key") key: string) {
    return this.content.revisions(key);
  }
}
