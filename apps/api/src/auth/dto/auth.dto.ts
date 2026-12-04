import { IsEmail, IsString, Length, MinLength } from "class-validator";

export class LoginDto {
  @IsEmail({}, { message: "Informe um e-mail válido" })
  email!: string;

  @IsString()
  @Length(8, 72, { message: "A senha deve ter de 8 a 72 caracteres" })
  password!: string;
}

export class FirstAccessDto {
  @IsString()
  @MinLength(32, { message: "Token inválido" })
  token!: string;

  @IsString()
  @Length(8, 72, { message: "A senha deve ter de 8 a 72 caracteres" })
  password!: string;
}

export class ChangePasswordDto {
  @IsString()
  @Length(8, 72, { message: "A senha deve ter de 8 a 72 caracteres" })
  newPassword!: string;
}
