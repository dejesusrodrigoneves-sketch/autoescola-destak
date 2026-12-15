import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from "class-validator";

export class CreatePlanDto {
  @IsString()
  @Length(3, 60, { message: "O nome deve ter de 3 a 60 caracteres" })
  name!: string;

  @IsString()
  @Length(1, 40, { message: "Informe a categoria (ex.: A, B, AB)" })
  category!: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  description?: string;

  @IsInt({ message: "Valor em centavos" })
  @Min(500, { message: "O preço mínimo do plano é R$ 5,00 (limite do gateway de pagamento)." })
  priceCents!: number;

  @IsInt()
  @Min(1)
  @Max(12)
  maxInstallments!: number;

  @IsArray()
  @ArrayMaxSize(10, { message: "No máximo 10 itens" })
  @IsString({ each: true })
  includes!: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  order?: number;
}

export class UpdatePlanDto {
  @IsOptional()
  @IsString()
  @Length(3, 60)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 40, { message: "Informe a categoria (ex.: A, B, AB)" })
  category?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(500, { message: "O preço mínimo do plano é R$ 5,00 (limite do gateway de pagamento)." })
  priceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  maxInstallments?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  includes?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  order?: number;
}

export class SetPlanStatusDto {
  @IsBoolean()
  active!: boolean;
}
