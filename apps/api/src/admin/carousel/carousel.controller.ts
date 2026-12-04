import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from "class-validator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { AdminCarouselService, type CarouselKind } from "./carousel.service";

class CreateCarouselItemDto {
  @IsIn(["TESTIMONIALS", "APPROVED_PHOTOS"])
  carousel!: CarouselKind;

  @IsOptional()
  @IsIn(["FOTO", "VIDEO"])
  mediaType?: "FOTO" | "VIDEO";

  @IsOptional()
  @IsString()
  @Length(0, 60)
  studentName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  category?: string;

  @IsOptional()
  @IsString()
  @Length(0, 400)
  text?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  imageAlt?: string;

  @IsOptional()
  @IsBoolean()
  consentImage?: boolean;

  @IsOptional()
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  order?: number;
}

class UpdateCarouselItemDto {
  @IsOptional()
  @IsIn(["FOTO", "VIDEO"])
  mediaType?: "FOTO" | "VIDEO";

  @IsOptional()
  @IsString()
  @Length(0, 60)
  studentName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  category?: string;

  @IsOptional()
  @IsString()
  @Length(0, 400)
  text?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  imageAlt?: string;

  @IsOptional()
  @IsBoolean()
  consentImage?: boolean;

  @IsOptional()
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  order?: number;
}

@Controller("admin/carousels")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminCarouselController {
  constructor(private readonly carousel: AdminCarouselService) {}

  @Get()
  list(@Query("carousel") carousel?: CarouselKind) {
    return this.carousel.list(carousel);
  }

  @Post()
  create(
    @Body() dto: CreateCarouselItemDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.carousel.create(dto, user.id, request.ip ?? null);
  }

  @Patch(":id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateCarouselItemDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.carousel.update(id, dto, user.id, request.ip ?? null);
  }

  @Delete(":id")
  remove(
    @Param("id") id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.carousel.remove(id, user.id, request.ip ?? null);
  }
}
