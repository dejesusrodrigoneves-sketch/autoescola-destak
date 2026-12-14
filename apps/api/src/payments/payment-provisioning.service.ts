import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { generateToken, hashToken } from "../auth/token.util";

type TxClient = Prisma.TransactionClient | PrismaClient;

/** Validade do link de primeiro acesso gerado no pagamento (decisão do dono: 24h). */
const FIRST_ACCESS_HOURS = 24;

/** Campos da Charge usados para provisionar/vincular o aluno no pagamento. */
export type ChargeBuyerFields = {
  id: string;
  kind: string;
  studentId?: string | null;
  buyerName: string;
  buyerCpf: string;
  buyerEmail?: string | null;
  buyerPhone: string;
  buyerBirthDate?: Date | string | null;
  buyerAddress?: string | null;
  buyerAddressNumber?: string | null;
  buyerAddressComplement?: string | null;
  buyerProvince?: string | null;
  buyerPostalCode?: string | null;
  buyerCity?: string | null;
  buyerState?: string | null;
  /** Prova do aceite de WhatsApp no checkout (Charge.consentWhatsapp). */
  consentWhatsapp?: boolean | null;
};

export type ProvisionedStudent = {
  id: string;
  userId: string;
  phone: string;
  consentWhatsapp: boolean;
};

/**
 * Provisionamento de aluno a partir de uma cobrança paga.
 *
 * - charge.kind === "PLAN" sem studentId: cria User(STUDENT, PENDING) + Student
 *   com os dados do comprador e vincula charge.studentId, na mesma transação.
 * - CPF é a identidade: se Student.cpf já existe, só vincula (nunca duplica).
 * - charge já com studentId: retorna o aluno existente.
 * - charge EXTRA sem studentId: retorna null (nada a provisionar).
 */
@Injectable()
export class PaymentProvisioningService {
  private readonly logger = new Logger(PaymentProvisioningService.name);

  async ensureChargeStudent(
    tx: TxClient,
    charge: ChargeBuyerFields,
  ): Promise<ProvisionedStudent | null> {
    if (charge.studentId) {
      const existing = await tx.student.findUnique({
        where: { id: charge.studentId },
        select: { id: true, userId: true, phone: true, consentWhatsapp: true },
      });
      if (existing) return existing;
      // studentId fantasma: segue como se não existisse
      this.logger.warn(`charge ${charge.id} aponta para student ${charge.studentId} inexistente; provisionando por CPF`);
    }

    if (charge.kind !== "PLAN") return null;

    const cpf = charge.buyerCpf.replace(/\D/g, "");
    const existing = await tx.student.findUnique({
      where: { cpf },
      select: { id: true, userId: true, phone: true, consentWhatsapp: true },
    });
    if (existing) {
      await tx.charge.update({ where: { id: charge.id }, data: { studentId: existing.id } });
      return existing;
    }

    const email = await this.resolveEmail(tx, charge.buyerEmail, cpf);

    try {
      const user = await tx.user.create({
        data: {
          name: charge.buyerName.trim(),
          email,
          // Sem senha utilizável: o acesso nasce pelo link de primeiro acesso.
          passwordHash: "pending-first-access",
          role: "STUDENT",
          status: "PENDING",
          mustChangePassword: true,
        },
      });

      const student = await tx.student.create({
        data: {
          userId: user.id,
          cpf,
          phone: charge.buyerPhone.replace(/\D/g, ""),
          birthDate: charge.buyerBirthDate ? new Date(charge.buyerBirthDate) : null,
          address: charge.buyerAddress ?? null,
          addressNumber: charge.buyerAddressNumber ?? null,
          addressComplement: charge.buyerAddressComplement ?? null,
          province: charge.buyerProvince ?? null,
          city: charge.buyerCity ?? null,
          state: charge.buyerState ?? null,
          postalCode: charge.buyerPostalCode?.replace(/\D/g, "") ?? null,
          // Consentimento só vale se veio do checkout (prova na Charge).
          consentWhatsapp: charge.consentWhatsapp === true,
          consentWhatsappAt: charge.consentWhatsapp === true ? new Date() : null,
        },
      });

      await tx.charge.update({ where: { id: charge.id }, data: { studentId: student.id } });

      this.logger.log(`aluno auto-provisionado pelo pagamento ${charge.id}: student ${student.id}`);
      return { id: student.id, userId: user.id, phone: student.phone, consentWhatsapp: student.consentWhatsapp };
    } catch (error) {
      // Corrida (webhook × markPaid): UNIQUE de cpf perdeu a disputa → relê.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const winner = await tx.student.findUnique({
          where: { cpf },
          select: { id: true, userId: true, phone: true, consentWhatsapp: true },
        });
        if (winner) {
          await tx.charge.update({ where: { id: charge.id }, data: { studentId: winner.id } });
          return winner;
        }
      }
      throw error;
    }
  }

  /** Email livre para o novo User; colisão vira placeholder derivado do CPF (nunca exposto ao aluno). */
  private async resolveEmail(tx: TxClient, buyerEmail: string | null | undefined, cpf: string): Promise<string> {
    const email = buyerEmail?.trim().toLowerCase();
    if (!email) return `cpf-${cpf}@sem-email.destak.local`;
    const taken = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (!taken) return email;
    this.logger.warn(`email ${email} já existe; criando conta de pagamento com placeholder derivado do CPF`);
    return `cpf-${cpf}@sem-email.destak.local`;
  }

  /**
   * Emite token FIRST_ACCESS (24h, uso único) na MESMA transação e retorna a URL
   * completa de primeiro acesso. O token claro nunca vai para log nem para o banco.
   */
  async issueFirstAccessToken(tx: TxClient, userId: string): Promise<string> {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + FIRST_ACCESS_HOURS * 60 * 60 * 1000);

    await tx.passwordResetToken.create({
      data: { userId, tokenHash: hashToken(token), purpose: "FIRST_ACCESS", expiresAt },
    });

    const base = process.env.APP_PUBLIC_URL ?? "http://localhost:5173";
    return `${base}/primeiro-acesso?token=${token}`;
  }
}
