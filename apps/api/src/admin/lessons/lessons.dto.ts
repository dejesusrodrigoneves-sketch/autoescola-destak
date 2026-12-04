import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Max, Min } from "class-validator";

export class CreateLessonDto {
  @IsString()
  enrollmentId!: string;

  @IsString()
  instructorId!: string;

  @IsOptional()
  @IsIn(["PRACTICAL", "THEORETICAL"])
  type?: "PRACTICAL" | "THEORETICAL";

  @IsISO8601({}, { message: "Informe data e hora validas" })
  scheduledAt!: string;

  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(240)
  durationMin?: number;
}

export class AttendanceDto {
  @IsIn(["DONE", "ABSENT"], { message: "Situacao invalida" })
  status!: "DONE" | "ABSENT";
}

export class CancelLessonDto {
  @IsString()
  @Length(3, 200)
  reason!: string;
}

export class AnalysisDto {
  @IsString()
  @Length(1, 2000, { message: "A analise deve ter de 1 a 2000 caracteres" })
  analysis!: string;
}
