import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from "class-validator";
import { Throttle } from "@nestjs/throttler";
import { CheckoutService } from "../payments/checkout.service";

/**
 * Nao existe campo de cartao aqui de proposito: o cartao e digitado na fatura
 * hospedada do Asaas (invoiceUrl), nunca neste servidor (spec, F6/15.1).
 * O ValidationPipe com forbidNonWhitelisted rejeita numero/CVV.
 */
class CheckoutDto {
  /** Mesma chave apenas para retry do MESMO payload; impede cobranca duplicada. */
  @IsUUID(4, { message: "Chave de idempotência inválida" })
  idempotencyKey!: string;

  @IsString()
  planId!: string;

  @IsString()
  @Length(3, 80, { message: "Informe o nome completo" })
  name!: string;

  @Matches(/^\d{11}$/, { message: "CPF deve ter 11 dígitos" })
  cpf!: string;

  @Matches(/^\d{10,11}$/, { message: "WhatsApp deve ter DDD e número" })
  phone!: string;

  @IsOptional()
  @IsEmail({}, { message: "E-mail inválido" })
  email?: string;

  @IsIn(["PIX", "BOLETO", "CREDIT_CARD"], { message: "Forma de pagamento inválida" })
  method!: "PIX" | "BOLETO" | "CREDIT_CARD";

  /** Data de nascimento (obrigatório: alimenta o cadastro do aluno no pagamento). */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Nascimento deve estar no formato AAAA-MM-DD" })
  birthDate!: string;

  @IsString()
  @Length(1, 120, { message: "Informe o endereço (rua)" })
  address!: string;

  @IsString()
  @Length(1, 20, { message: "Informe o número do endereço" })
  addressNumber!: string;

  @IsOptional()
  @IsString()
  @Length(1, 60, { message: "Complemento inválido" })
  complement?: string;

  @IsString()
  @Length(1, 60, { message: "Informe o bairro" })
  province!: string;

  @Matches(/^\d{5}-?\d{3}$/, { message: "CEP inválido (8 dígitos)" })
  postalCode!: string;

  @IsString()
  @Length(1, 60, { message: "Informe a cidade" })
  city!: string;

  @IsIn(
    ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"],
    { message: "UF inválida" },
  )
  state!: string;

  @IsOptional()
  @IsInt()
  @Min(1, { message: "Mínimo de 1 parcela" })
  @Max(12, { message: "Máximo de 12 parcelas" })
  installments?: number;

  /**
   * Aceite obrigatorio dos termos e da politica de privacidade (LGPD art. 8º
   * + CDC). Sem isso, o servidor recusa com 422 e nada e criado.
   */
  @IsBoolean({ message: "É preciso aceitar os termos e a política de privacidade" })
  consentTerms!: boolean;

  /**
   * Aceite obrigatorio de receber confirmacoes e avisos por WhatsApp (LGPD art. 8º).
   * Sem isso, o pagamento nao gera link de acesso nem aviso ao aluno.
   */
  @IsBoolean({ message: "É preciso aceitar receber confirmações e avisos por WhatsApp" })
  consentWhatsapp!: boolean;
}

@Controller("public")
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post("checkout")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@Body() dto: CheckoutDto, @Req() request: Request) {
    // Mapeamento explicito: campos opcionais do DTO viram `string | undefined`
    // no contrato do servico (exigencia do exactOptionalPropertyTypes).
    return this.checkout.create({
      idempotencyKey: dto.idempotencyKey,
      planId: dto.planId,
      name: dto.name,
      cpf: dto.cpf,
      phone: dto.phone,
      email: dto.email,
      method: dto.method,
      birthDate: dto.birthDate,
      address: dto.address,
      addressNumber: dto.addressNumber,
      complement: dto.complement,
      province: dto.province,
      postalCode: dto.postalCode,
      city: dto.city,
      state: dto.state,
      installments: dto.installments,
      consentTerms: dto.consentTerms,
      consentWhatsapp: dto.consentWhatsapp,
      ip: request.ip ?? null,
    });
  }

  @Get("charges/:token")
  byToken(@Param("token") token: string) {
    return this.checkout.byToken(token);
  }
}
