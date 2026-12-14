import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from "class-validator";

export class CreateStudentDto {
  @IsString()
  @Length(3, 80, { message: "O nome deve ter de 3 a 80 caracteres" })
  name!: string;

  @IsEmail({}, { message: "Informe um e-mail válido" })
  email!: string;

  @Matches(/^\d{11}$/, { message: "CPF deve ter 11 dígitos" })
  cpf!: string;

  @Matches(/^\d{10,11}$/, { message: "Telefone deve ter DDD e número" })
  phone!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  notes?: string;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(200)
  contractedLessons?: number;

  /** Consentimento de receber avisos por WhatsApp (LGPD art. 8º). Grava consentWhatsappAt. */
  @IsOptional()
  @IsBoolean()
  consentWhatsapp?: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  address?: string;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  addressNumber?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  addressComplement?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  province?: string;

  @IsOptional()
  @Matches(/^\d{0,8}$/, { message: "CEP deve ter só dígitos" })
  postalCode?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  city?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2)
  state?: string;
}

export class UpdateStudentDto {
  @IsOptional()
  @IsString()
  @Length(3, 80)
  name?: string;

  @IsOptional()
  @IsEmail({}, { message: "E-mail inválido" })
  email?: string;

  @IsOptional()
  @Matches(/^\d{11}$/, { message: "CPF deve ter 11 dígitos" })
  cpf?: string;

  @IsOptional()
  @Matches(/^\d{10,11}$/, { message: "Telefone deve ter DDD e número" })
  phone?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  notes?: string;

  @IsOptional()
  @IsString()
  status?: "ACTIVE" | "BLOCKED" | "INACTIVE";

  @IsOptional()
  @IsBoolean()
  consentWhatsapp?: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  address?: string;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  addressNumber?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  addressComplement?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  province?: string;

  @IsOptional()
  @Matches(/^\d{0,8}$/, { message: "CEP deve ter só dígitos" })
  postalCode?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  city?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2)
  state?: string;

  @IsOptional()
  @IsString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  guardianName?: string;

  @IsOptional()
  @Matches(/^\d{0,11}$/, { message: "CPF do responsável deve ter só dígitos" })
  guardianCpf?: string;

  @IsOptional()
  @IsBoolean()
  guardianConsent?: boolean;
}

export class CreateInstructorDto {
  @IsString()
  @Length(3, 80)
  name!: string;

  @IsEmail({}, { message: "Informe um e-mail válido" })
  email!: string;

  @IsOptional()
  @Matches(/^\d{10,11}$/, { message: "Telefone deve ter DDD e número" })
  phone?: string;
}

export class CreateEnrollmentDto {
  @IsString()
  studentId!: string;

  @IsString()
  planId!: string;

  @IsInt()
  @Min(0)
  @Max(200)
  contractedLessons!: number;
}
