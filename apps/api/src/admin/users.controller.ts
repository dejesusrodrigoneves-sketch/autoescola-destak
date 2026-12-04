import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { IsIn, IsOptional, IsString, Length, MinLength } from "class-validator";
import { AuthService, type Role } from "../auth/auth.service";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard, type AuthenticatedUser } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";

class CreateUserDto {
  @IsString()
  @Length(3, 80)
  name!: string;

  @IsString()
  @Length(3, 120)
  email!: string;

  @IsIn(["ADMIN", "INSTRUCTOR"])
  role!: "ADMIN" | "INSTRUCTOR";

  @IsOptional()
  @IsString()
  @Length(8, 72)
  password?: string;

  @IsString()
  @MinLength(8, { message: "Informe sua senha atual" })
  currentPassword!: string;
}

class ResetPasswordDto {
  @IsString()
  @MinLength(8, { message: "Informe sua senha atual" })
  currentPassword!: string;

  @IsOptional()
  @IsString()
  @Length(8, 72)
  password?: string;
}

@Controller("admin/users")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ADMIN")
export class AdminUsersController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  list(@Query("role") role?: string) {
    const parsed = role === "ADMIN" || role === "INSTRUCTOR" || role === "STUDENT" ? (role as Role) : undefined;
    return this.auth.listUsers(parsed);
  }

  /** Cria novo admin ou instrutor com senha provisoria (troca obrigatoria no 1o acesso). */
  @Post()
  create(@Body() dto: CreateUserDto, @CurrentUser() user: AuthenticatedUser) {
    return this.auth.adminCreateUser(dto, user.id, dto.currentPassword);
  }

  /**
   * Gera o link de primeiro acesso / redefinicao de senha.
   * Unica forma de "entregar" acesso por mensagem: link de 24 h, uso unico.
   * Senhas nunca sao enviadas por WhatsApp ou e-mail (decisao do dono).
   */
  @Post(":id/password-link")
  createPasswordLink(@Param("id") id: string) {
    return this.auth.createPasswordLink(id);
  }

  /** Redefine a senha de outro usuario. Exige a senha ATUAL do admin requisitante. */
  @Post(":id/reset-password")
  resetPassword(
    @Param("id") id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.auth.adminResetPassword(id, user.id, dto.currentPassword, dto.password);
  }
}
