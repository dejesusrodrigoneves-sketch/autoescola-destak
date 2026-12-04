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
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import {
  CreateEnrollmentDto,
  CreateInstructorDto,
  CreateStudentDto,
  UpdateStudentDto,
} from "./students.dto";
import { AdminStudentsService } from "./students.service";

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminStudentsController {
  constructor(private readonly students: AdminStudentsService) {}

  @Get("students")
  list(@Query("q") search?: string, @Query("includeRemoved") includeRemoved?: string) {
    return this.students.list(search, includeRemoved === "true");
  }

  @Post("students")
  create(
    @Body() dto: CreateStudentDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.students.create(dto, user.id, request.ip ?? null);
  }

  @Patch("students/:id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateStudentDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.students.update(id, dto, user.id, request.ip ?? null);
  }

  /**
   * Exclui o cadastro do aluno (LGPD). Com cobrancas: anonimiza e mantem
   * registros fiscais por 5 anos. Sem cobrancas: apaga de vez.
   */
  @Delete("students/:id")
  remove(
    @Param("id") id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.students.remove(id, user.id, request.ip ?? null);
  }

  @Post("enrollments")
  createEnrollment(
    @Body() dto: CreateEnrollmentDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.students.createEnrollment(dto, user.id, request.ip ?? null);
  }

  @Get("instructors")
  listInstructors() {
    return this.students.listInstructors();
  }

  @Post("instructors")
  createInstructor(
    @Body() dto: CreateInstructorDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ) {
    return this.students.createInstructor(dto, user.id, request.ip ?? null);
  }
}
