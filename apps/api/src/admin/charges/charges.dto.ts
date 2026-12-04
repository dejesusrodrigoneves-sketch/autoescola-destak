import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from "class-validator";

export class CreateChargeDto {
  @IsString()
  studentId!: string;

  @IsString()
  @Length(3, 120, { message: "A descrição deve ter de 3 a 120 caracteres" })
  description!: string;

  @IsInt({ message: "Valor em centavos" })
  @Min(1, { message: "O valor precisa ser maior que zero" })
  amountCents!: number;

  @IsISO8601({}, { message: "Informe a data de vencimento" })
  dueDate!: string;

  @IsOptional()
  @IsInt()
  @Min(1, { message: "Mínimo de 1 parcela" })
  @Max(12, { message: "Máximo de 12 parcelas" })
  installments?: number;

  @IsOptional()
  @IsIn(["BOLETO", "PIX"], { message: "Forma de pagamento inválida" })
  method?: "BOLETO" | "PIX";
}
