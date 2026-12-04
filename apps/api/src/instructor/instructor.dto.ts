import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

export class StartLessonDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  studentIds!: string[];
}

export class ReportItemDto {
  @IsString()
  studentId!: string;

  @IsOptional()
  @IsIn(["EVOLUINDO", "ATENCAO", "APTO"], { message: "Desempenho inválido" })
  performance?: "EVOLUINDO" | "ATENCAO" | "APTO";

  @IsOptional()
  @IsString()
  @Length(0, 2000, { message: "O relatório deve ter até 2000 caracteres" })
  content?: string;
}

export class SaveReportsDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReportItemDto)
  reports!: ReportItemDto[];
}
