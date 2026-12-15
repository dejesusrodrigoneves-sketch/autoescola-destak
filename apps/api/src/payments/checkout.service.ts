import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { ChargeMethod, ChargeStatus, PrismaClient } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  AsaasClient,
  AsaasError,
  centsToDecimal,
  toAsaasDate,
  type AsaasPayment,
} from "./asaas.client";
import {
  isAsaasCallbackDomainError,
  isAsaasMinValueError,
  MIN_CHARGE_CENTS,
  MIN_CHARGE_MESSAGE,
  PAYMENT_START_UNAVAILABLE_MESSAGE,
} from "./asaas-errors";
import { resolveAsaasCallbackUrl } from "./asaas-callback";

export type CheckoutInput = {
  idempotencyKey: string;
  planId: string;
  name: string;
  cpf: string;
  phone: string;
  email: string | undefined;
  method: "PIX" | "BOLETO" | "CREDIT_CARD";
  /** yyyy-MM-dd — obrigatório (dono: todos os dados são obrigatórios no cadastro). */
  birthDate: string;
  address: string;
  addressNumber: string;
  complement?: string | undefined;
  province: string;
  postalCode: string;
  city: string;
  state: string;
  installments: number | undefined;
  consentTerms: boolean;
  /** Aceite de receber confirmações/avisos por WhatsApp (LGPD art. 8º). Obrigatório. */
  consentWhatsapp: boolean;
  ip: string | null;
};

type StoredCharge = {
  id: string;
  publicToken: string;
  status: ChargeStatus;
  method: ChargeMethod;
  amountCents: number;
  installments: number;
  dueDate: Date | null;
  externalReference: string;
  planId: string | null;
  description: string | null;
  buyerName: string;
  buyerCpf: string;
  buyerEmail: string | null;
  buyerPhone: string;
  buyerBirthDate: Date | null;
  buyerAddress: string | null;
  buyerAddressNumber: string | null;
  buyerAddressComplement: string | null;
  buyerProvince: string | null;
  buyerPostalCode: string | null;
  buyerCity: string | null;
  buyerState: string | null;
  consentWhatsapp: boolean | null;
  asaasCustomerId: string | null;
  asaasPaymentId: string | null;
  invoiceUrl: string | null;
  pixPayload: string | null;
  gatewayState: string;
  gatewayError: string | null;
  idempotencyKey: string | null;
};

/** Versao dos termos/privacidade aceita no checkout. Muda a cada alteracao dos textos legais. */
export const TERMS_VERSION = "2026-11-19";

const DUE_IN_DAYS = 3;

/** CPF com digitos verificadores; rejeita sequencias repetidas antes do gateway. */
export function isValidCpf(value: string): boolean {
  const cpf = value.replace(/\D/g, "");
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  const digit = (length: number): number => {
    let sum = 0;
    for (let index = 0; index < length - 1; index += 1) {
      sum += Number(cpf[index]) * (length - index);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  return digit(10) === Number(cpf[9]) && digit(11) === Number(cpf[10]);
}

function sameCheckout(input: CheckoutInput, charge: StoredCharge): boolean {
  return (
    charge.planId === input.planId &&
    charge.buyerName === input.name.trim() &&
    charge.buyerCpf === input.cpf.replace(/\D/g, "") &&
    charge.buyerPhone === input.phone.replace(/\D/g, "") &&
    charge.buyerEmail === (input.email?.trim().toLowerCase() || null) &&
    charge.method === input.method &&
    charge.installments === (input.installments ?? 1) &&
    (charge.buyerAddress ?? null) === (input.address?.trim() || null) &&
    (charge.buyerAddressNumber ?? null) === (input.addressNumber?.trim() || null) &&
    (charge.buyerAddressComplement ?? null) === (input.complement?.trim() || null) &&
    (charge.buyerProvince ?? null) === (input.province?.trim() || null) &&
    (charge.buyerPostalCode ?? null) === (input.postalCode?.replace(/\D/g, "") || null) &&
    (charge.buyerCity ?? null) === (input.city?.trim() || null) &&
    (charge.buyerState ?? null) === (input.state?.trim().toUpperCase() || null) &&
    (charge.consentWhatsapp ?? null) === input.consentWhatsapp
  );
}

/** 'yyyy-MM-dd' -> Date em UTC (meia-noite), sem deslocar o dia pelo fuso. */
function parseBirthDate(value: string | undefined): Date | null {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

@Injectable()
export class CheckoutService {
  private readonly asaas = new AsaasClient();
  private readonly logger = new Logger(CheckoutService.name);

  constructor(private readonly prisma: PrismaService) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  private result(charge: StoredCharge) {
    return {
      id: charge.id,
      publicToken: charge.publicToken,
      status: charge.status,
      method: charge.method,
      amountCents: charge.amountCents,
      installments: charge.installments,
      dueDate: charge.dueDate,
      redirectUrl: charge.method === "CREDIT_CARD" ? charge.invoiceUrl : null,
      invoiceUrl: charge.invoiceUrl,
      pixPayload: charge.pixPayload,
    };
  }

  /**
   * Persiste a falha do gateway sem nunca mascarar o erro principal: uma
   * falha secundária de banco é só warn e não substitui o 503 esperado.
   */
  private async safeRecordGatewayError(db: PrismaClient, chargeId: string, error: unknown) {
    try {
      await db.charge.update({
        where: { id: chargeId },
        data: {
          gatewayState: "RECONCILE",
          // Nao persistir resposta bruta: pode conter dados sensiveis da integracao.
          gatewayError: error instanceof Error ? error.name : "Error",
        },
      });
    } catch (secondary) {
      this.logger.warn(
        `Falha ao gravar gatewayError da cobrança ${chargeId}: ${secondary instanceof Error ? secondary.name : "Error"}`,
      );
    }
  }

  /**
   * Registro interno estruturado + erro seguro ao pagador. Log permitido:
   * chargeId, contexto, nome do erro, status e code do Asaas. Nunca corpo
   * bruto, dados pessoais além do necessário ou chave de API.
   */
  private async failPayment(
    db: PrismaClient,
    chargeId: string,
    cause: unknown,
    context: string,
  ): Promise<never> {
    const asaas = cause instanceof AsaasError ? cause : null;
    const alert = asaas && (asaas.status === 401 || asaas.status === 403) ? "OP-ALERT" : "GATEWAY";
    this.logger.error(
      `${alert} ${context} cobrança ${chargeId}: ${cause instanceof Error ? cause.name : String(cause)}${asaas ? ` status=${asaas.status} code=${asaas.code ?? "-"}` : ""}`,
    );
    await this.safeRecordGatewayError(db, chargeId, cause);
    if (isAsaasMinValueError(cause)) {
      throw new BadRequestException(MIN_CHARGE_MESSAGE);
    }
    throw new ServiceUnavailableException(PAYMENT_START_UNAVAILABLE_MESSAGE);
  }

  async create(input: CheckoutInput) {
    if (!this.asaas.isConfigured()) {
      throw new ServiceUnavailableException(
        "Pagamento online indisponível: Asaas não configurado neste ambiente",
      );
    }

    const db = this.db();
    const plan = await db.plan.findUnique({
      where: { id: input.planId },
      select: { id: true, name: true, priceCents: true, maxInstallments: true, active: true },
    });

    if (!plan || !plan.active) {
      throw new NotFoundException("Plano não encontrado ou inativo");
    }

    // Defesa em profundidade: a origem (DTO do plano) já impede preço baixo;
    // aqui protege o pagador caso um plano inválido exista no banco.
    if (plan.priceCents < MIN_CHARGE_CENTS) {
      this.logger.warn(
        `Plano ${plan.id} com priceCents=${plan.priceCents} abaixo do mínimo do gateway`,
      );
      throw new BadRequestException(MIN_CHARGE_MESSAGE);
    }

    const cpf = input.cpf.replace(/\D/g, "");
    if (!isValidCpf(cpf)) throw new BadRequestException("CPF inválido");

    if (!input.consentTerms) {
      throw new BadRequestException("É preciso aceitar os termos de uso e a política de privacidade");
    }

    if (!input.consentWhatsapp) {
      throw new BadRequestException(
        "É preciso aceitar receber confirmações e avisos da autoescola por WhatsApp",
      );
    }

    // Dados do cadastro são obrigatórios (decisão do dono): nascimento, CEP e
    // endereço completo alimentam o Student criado no pagamento.
    for (const [field, label] of [
      ["birthDate", "data de nascimento"],
      ["postalCode", "CEP"],
      ["address", "endereço (rua)"],
      ["addressNumber", "número do endereço"],
      ["province", "bairro"],
      ["city", "cidade"],
      ["state", "UF"],
    ] as const) {
      const value = input[field];
      if (!value || !value.trim()) {
        throw new BadRequestException(`Informe a ${label}`);
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate) || Number.isNaN(new Date(input.birthDate).getTime())) {
      throw new BadRequestException("Data de nascimento inválida (use AAAA-MM-DD)");
    }
    if (!/^\d{5}-?\d{3}$/.test(input.postalCode)) {
      throw new BadRequestException("CEP inválido (8 dígitos)");
    }
    if (!/^[A-Z]{2}$/.test(input.state.trim().toUpperCase())) {
      throw new BadRequestException("UF inválida");
    }

    const installments = input.installments ?? 1;
    if (!Number.isInteger(installments) || installments < 1) {
      throw new BadRequestException("Número de parcelas inválido");
    }
    if (installments > plan.maxInstallments) {
      throw new BadRequestException(
        `Este plano permite no máximo ${plan.maxInstallments} parcela(s)`,
      );
    }
    if (installments > 1 && input.method !== "CREDIT_CARD") {
      throw new BadRequestException("Parcelamento só é permitido no cartão de crédito");
    }

    let charge = (await db.charge.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    })) as StoredCharge | null;
    let resumed = charge !== null;

    if (charge && !sameCheckout(input, charge)) {
      throw new ConflictException("Esta chave de idempotência já foi usada com outros dados");
    }

    if (!charge) {
      const externalReference = `destak-${randomBytes(8).toString("hex")}`;
      const publicToken = randomBytes(16).toString("hex");
      const dueDate = new Date(Date.now() + DUE_IN_DAYS * 24 * 60 * 60 * 1000);

      try {
        charge = (await db.charge.create({
          data: {
            publicToken,
            idempotencyKey: input.idempotencyKey,
            gatewayState: "NOT_STARTED",
            kind: "PLAN",
            method: input.method,
            status: "PENDING",
            planId: plan.id,
            description: plan.name,
            buyerName: input.name.trim(),
            buyerCpf: cpf,
            buyerEmail: input.email?.trim().toLowerCase() || null,
            buyerPhone: input.phone.replace(/\D/g, ""),
            buyerBirthDate: parseBirthDate(input.birthDate),
            buyerAddress: input.address?.trim() || null,
            buyerAddressNumber: input.addressNumber?.trim() || null,
            buyerAddressComplement: input.complement?.trim() || null,
            buyerProvince: input.province?.trim() || null,
            buyerPostalCode: input.postalCode?.replace(/\D/g, "") || null,
            buyerCity: input.city?.trim() || null,
            buyerState: input.state?.trim().toUpperCase() || null,
            amountCents: plan.priceCents,
            installments,
            externalReference,
            dueDate,
            termsVersion: TERMS_VERSION,
            termsAcceptedAt: new Date(),
            termsAcceptedIp: input.ip,
            consentWhatsapp: input.consentWhatsapp,
            consentWhatsappAt: input.consentWhatsapp ? new Date() : null,
          },
        })) as StoredCharge;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
          throw error;
        }

        charge = (await db.charge.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        })) as StoredCharge | null;
        if (!charge) throw error;
        resumed = true;

        if (!sameCheckout(input, charge)) {
          throw new ConflictException("Esta chave de idempotência já foi usada com outros dados");
        }
      }
    }

    if (charge.gatewayState === "READY") return this.result(charge);

    let current = charge;

    if (!current.asaasCustomerId) {
      try {
        const birthDate = current.buyerBirthDate;
        const customer = await this.asaas.createCustomer({
          name: current.buyerName,
          cpfCnpj: current.buyerCpf,
          email: current.buyerEmail ?? undefined,
          mobilePhone: current.buyerPhone,
          externalReference: current.externalReference,
          birthDate: birthDate ? birthDate.toISOString().slice(0, 10) : undefined,
          address: current.buyerAddress ?? undefined,
          addressNumber: current.buyerAddressNumber ?? undefined,
          complement: current.buyerAddressComplement ?? undefined,
          province: current.buyerProvince ?? undefined,
          postalCode: current.buyerPostalCode ?? undefined,
        });

        current = (await db.charge.update({
          where: { id: current.id },
          data: {
            asaasCustomerId: customer.id,
            gatewayState: "CUSTOMER_CREATED",
            gatewayError: null,
          },
        })) as StoredCharge;
      } catch (error) {
        await this.failPayment(db, current.id, error, "createCustomer");
      }
    }

    const customerId = current.asaasCustomerId;
    if (!customerId) {
      throw new ServiceUnavailableException("Cliente do pagamento não pôde ser reconciliado");
    }

    if (!current.asaasPaymentId) {
      let payment: AsaasPayment | null = null;

      // Em retry, primeiro reconcilia: o POST anterior pode ter funcionado sem resposta.
      if (resumed) {
        payment = await this.asaas
          .findPaymentByExternalReference(current.externalReference)
          .catch(() => null);
      }

      if (!payment) {
        const decision = resolveAsaasCallbackUrl(process.env, current.publicToken, current.method);
        if (decision.reason) {
          this.logger.warn(
            `Callback do Asaas desligado (${decision.reason}) para a cobrança ${current.id}`,
          );
        }
        // Payload idêntico nas duas tentativas; o retry remove apenas o callback.
        const paymentPayload = {
          customer: customerId,
          billingType: current.method,
          value: centsToDecimal(current.amountCents),
          dueDate: current.dueDate ? toAsaasDate(current.dueDate) : toAsaasDate(new Date()),
          description: current.description ?? plan.name,
          externalReference: current.externalReference,
          ...(current.installments > 1 ? { installmentCount: current.installments } : {}),
        };

        try {
          payment = await this.asaas.createPayment({
            ...paymentPayload,
            ...(decision.url ? { callbackSuccessUrl: decision.url } : {}),
          });
        } catch (cause) {
          payment = await this.asaas
            .findPaymentByExternalReference(current.externalReference)
            .catch(() => null);

          // Retry ÚNICO, restrito ao erro de domínio/callback e apenas quando o
          // primeiro POST realmente enviou callback. 5xx/rede NUNCA repetem o
          // POST automaticamente: pode criar cobrança duplicada — reconciliar
          // e, sem resposta, deixar em RECONCILE para conciliação manual.
          if (!payment && decision.url && isAsaasCallbackDomainError(cause)) {
            try {
              payment = await this.asaas.createPayment({ ...paymentPayload });
            } catch (retryCause) {
              payment = await this.asaas
                .findPaymentByExternalReference(current.externalReference)
                .catch(() => null);
              if (!payment) {
                throw await this.failPayment(db, current.id, retryCause, "createPayment-retry");
              }
            }
          }

          if (!payment) {
            throw await this.failPayment(db, current.id, cause, "createPayment");
          }
        }
      }

      current = (await db.charge.update({
        where: { id: current.id },
        data: {
          asaasPaymentId: payment.id,
          asaasCustomerId: customerId,
          invoiceUrl: payment.invoiceUrl ?? payment.bankSlipUrl ?? null,
          gatewayState: "PAYMENT_CREATED",
          gatewayError: null,
        },
      })) as StoredCharge;
    }

    const paymentId = current.asaasPaymentId;
    if (!paymentId) {
      throw new ServiceUnavailableException("Pagamento não pôde ser reconciliado");
    }

    let pixPayload = current.pixPayload;
    if (current.method === "PIX" && !pixPayload) {
      try {
        pixPayload = (await this.asaas.getPixQrCode(paymentId)).payload;
      } catch {
        // A fatura hospedada continua disponivel quando o QR nao pode ser lido.
        pixPayload = null;
      }
    }

    current = (await db.charge.update({
      where: { id: current.id },
      data: { pixPayload, gatewayState: "READY", gatewayError: null },
    })) as StoredCharge;

    return this.result(current);
  }

  async byToken(publicToken: string) {
    const db = this.db();

    const charge = await db.charge.findUnique({
      where: { publicToken },
      select: {
        id: true,
        publicToken: true,
        status: true,
        method: true,
        amountCents: true,
        dueDate: true,
        paidAt: true,
        invoiceUrl: true,
        pixPayload: true,
        buyerName: true,
        planId: true,
        description: true,
      },
    });

    if (!charge) throw new NotFoundException("Cobrança não encontrada");

    const plan = charge.planId
      ? await db.plan.findUnique({
          where: { id: charge.planId },
          select: { name: true, category: true },
        })
      : null;

    return {
      ...charge,
      planName: plan?.name ?? null,
      planCategory: plan?.category ?? null,
      description: charge.description ?? plan?.name ?? null,
    };
  }
}
