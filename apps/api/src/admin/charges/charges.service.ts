import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { AsaasClient, centsToDecimal, toAsaasDate } from "../../payments/asaas.client";
import { refundChargeStatus } from "../../payments/charge-state";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit.service";
import { NotificationsService } from "../../notifications/notifications.service";
import { PaymentProvisioningService } from "../../payments/payment-provisioning.service";
import type { CreateChargeDto } from "./charges.dto";
import { computeRefund } from "./refund-policy";

export type RefundInput = { reason: string };

/**
 * Transações interativas contra o pooler remoto: o default de 5s do Prisma
 * estoura com RTT alto (P2028 "Transaction not found") — markPaid roda
 * provisioning + outbox na mesma tx e precisa da folga.
 */
const TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 };

@Injectable()
export class AdminChargesService {
  private readonly asaas = new AsaasClient();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly provisioning: PaymentProvisioningService,
  ) {}

  private db(): PrismaClient {
    const db = this.prisma.db;
    if (!db) throw new ServiceUnavailableException("Banco de dados indisponível");
    return db;
  }

  async list() {
    const db = this.db();

    const charges = await db.charge.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        publicToken: true,
        buyerName: true,
        method: true,
        status: true,
        chargebackStatus: true,
        chargebackReason: true,
        amountCents: true,
        dueDate: true,
        paidAt: true,
        createdAt: true,
        invoiceUrl: true,
        planId: true,
        description: true,
        kind: true,
        installments: true,
        refunds: { select: { id: true, amountCents: true, status: true } },
      },
    });

    const planIds = Array.from(
      new Set(charges.map((charge) => charge.planId).filter((id): id is string => Boolean(id))),
    );

    const plans = planIds.length
      ? await db.plan.findMany({
          where: { id: { in: planIds } },
          select: { id: true, name: true },
        })
      : [];

    const planName = new Map(plans.map((plan) => [plan.id, plan.name]));

    return charges.map((charge) => ({
      ...charge,
      planName: charge.planId ? (planName.get(charge.planId) ?? null) : null,
    }));
  }

  /**
   * Cobrança avulsa: para aluno que não passou pelo site (matrícula no balcão,
   * aula extra, parcela negociada). Só o admin emite (BR-004).
   */
  async create(dto: CreateChargeDto, actorUserId: string, ip: string | null) {
    const db = this.db();

    if (!this.asaas.isConfigured()) {
      throw new ServiceUnavailableException(
        "Emissão indisponível: Asaas não configurado neste ambiente",
      );
    }

    const student = await db.student.findUnique({
      where: { id: dto.studentId },
      select: {
        id: true,
        cpf: true,
        phone: true,
        user: { select: { name: true, email: true } },
      },
    });

    if (!student) throw new NotFoundException("Aluno não encontrado");

    // Compara só a data: vencimento hoje é válido.
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dueDate = new Date(`${dto.dueDate.slice(0, 10)}T12:00:00.000Z`);

    if (Number.isNaN(dueDate.getTime())) {
      throw new BadRequestException("Data de vencimento inválida");
    }
    if (dueDate < today) {
      throw new BadRequestException("O vencimento não pode estar no passado");
    }

    const installments = dto.installments ?? 1;
    const method = dto.method ?? "BOLETO";

    // Reaproveita o cliente já criado para este aluno, quando existir.
    const previous = await db.charge.findFirst({
      where: { studentId: student.id, asaasCustomerId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { asaasCustomerId: true },
    });

    const externalReference = `destak-${randomBytes(8).toString("hex")}`;

    const customerId =
      previous?.asaasCustomerId ??
      (
        await this.asaas.createCustomer({
          name: student.user.name,
          cpfCnpj: student.cpf,
          email: student.user.email,
          mobilePhone: student.phone,
          externalReference,
        })
      ).id;

    const payment = await this.asaas.createPayment({
      customer: customerId,
      billingType: method,
      value: centsToDecimal(dto.amountCents),
      dueDate: toAsaasDate(dueDate),
      description: dto.description,
      externalReference,
      ...(installments > 1 ? { installmentCount: installments } : {}),
    });

    let pixPayload: string | null = null;

    if (method === "PIX") {
      try {
        pixPayload = (await this.asaas.getPixQrCode(payment.id)).payload;
      } catch {
        pixPayload = null;
      }
    }

    const charge = await db.charge.create({
      data: {
        publicToken: randomBytes(16).toString("hex"),
        kind: "EXTRA",
        method,
        status: "PENDING",
        studentId: student.id,
        description: dto.description,
        buyerName: student.user.name,
        buyerCpf: student.cpf,
        buyerEmail: student.user.email,
        buyerPhone: student.phone,
        amountCents: dto.amountCents,
        installments,
        externalReference,
        asaasPaymentId: payment.id,
        asaasCustomerId: customerId,
        invoiceUrl: payment.invoiceUrl ?? payment.bankSlipUrl ?? null,
        pixPayload,
        dueDate,
      },
      select: {
        id: true,
        publicToken: true,
        status: true,
        amountCents: true,
        installments: true,
        invoiceUrl: true,
      },
    });

    await this.audit.record({
      actorUserId,
      action: "CHARGE_CREATED",
      entity: "Charge",
      entityId: charge.id,
      after: {
        studentId: student.id,
        amountCents: dto.amountCents,
        installments,
        method,
        description: dto.description,
      },
      ip,
    });

    return charge;
  }

  async markPaid(id: string, note: string | undefined, actorUserId: string, ip: string | null) {
    const db = this.db();
    const charge = await db.charge.findUnique({
      where: { id },
      select: { id: true, status: true },
    });

    if (!charge) throw new NotFoundException("Cobrança não encontrada");
    if (charge.status !== "PENDING" && charge.status !== "OVERDUE") {
      throw new ConflictException("Só é possível dar baixa em cobrança em aberto");
    }

    // Baixa no balcão percorre o mesmo caminho do webhook: mesma transação
    // provisiona/vincula o aluno, emite link de 24h e enfileira os dois avisos.
    const updated = await db.$transaction(async (tx) => {
      const full = await tx.charge.findUnique({
        where: { id },
        select: {
          id: true,
          kind: true,
          studentId: true,
          consentWhatsapp: true,
          buyerName: true,
          buyerCpf: true,
          buyerPhone: true,
          buyerEmail: true,
          buyerBirthDate: true,
          buyerAddress: true,
          buyerAddressNumber: true,
          buyerAddressComplement: true,
          buyerProvince: true,
          buyerPostalCode: true,
          buyerCity: true,
          buyerState: true,
          amountCents: true,
          method: true,
          externalReference: true,
          asaasPaymentId: true,
          description: true,
          installments: true,
        },
      });
      if (!full) throw new NotFoundException("Cobrança não encontrada");

      const marked = await tx.charge.update({
        where: { id },
        data: { status: "PAID", paidAt: new Date(), paidByUserId: actorUserId },
        select: { id: true, status: true, paidAt: true },
      });

      const student = await this.provisioning.ensureChargeStudent(tx, full);
      const accessUrl = student ? await this.provisioning.issueFirstAccessToken(tx, student.userId) : null;
      await this.notifications.enqueuePaymentConfirmed({ ...full, paidAt: marked.paidAt }, tx, {
        accessUrl,
        student,
      });

      await this.audit.record({
        actorUserId,
        action: "CHARGE_MARKED_PAID",
        entity: "Charge",
        entityId: id,
        before: { status: charge.status },
        after: { status: "PAID", note: note ?? null },
        ip,
      });

      return marked;
    }, TX_OPTIONS);

    // Envio é assíncrono (outbox/cron); flush best-effort não bloqueia a resposta.
    void this.notifications.processPending().catch(() => undefined);

    return updated;
  }

  async cancel(id: string, reason: string, actorUserId: string, ip: string | null) {
    const db = this.db();
    const charge = await db.charge.findUnique({
      where: { id },
      select: { id: true, status: true },
    });

    if (!charge) throw new NotFoundException("Cobrança não encontrada");
    if (charge.status !== "PENDING" && charge.status !== "OVERDUE") {
      throw new ConflictException("Cobrança paga não é cancelada: use o estorno");
    }

    const updated = await db.charge.update({
      where: { id },
      data: { status: "CANCELED", canceledAt: new Date() },
      select: { id: true, status: true },
    });

    await this.audit.record({
      actorUserId,
      action: "CHARGE_CANCELED",
      entity: "Charge",
      entityId: id,
      before: { status: charge.status },
      after: { status: "CANCELED", reason },
      ip,
    });

    return updated;
  }

  /** Prévia do estorno: mostra quanto volta antes de confirmar. */
  async refundPreview(id: string) {
    const db = this.db();
    const charge = await db.charge.findUnique({
      where: { id },
      select: { id: true, status: true, amountCents: true, paidAt: true },
    });

    if (!charge) throw new NotFoundException("Cobrança não encontrada");
    if (charge.status !== "PAID" || !charge.paidAt) {
      throw new ConflictException("Só é possível estornar cobrança paga");
    }

    return computeRefund(charge.paidAt, charge.amountCents);
  }

  async refund(id: string, input: RefundInput, actorUserId: string, ip: string | null) {
    const db = this.db();

    const charge = await db.charge.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        amountCents: true,
        paidAt: true,
        asaasPaymentId: true,
        refunds: { select: { id: true, status: true, asaasRefundId: true, amountCents: true } },
      },
    });

    if (!charge) throw new NotFoundException("Cobrança não encontrada");
    if (charge.status !== "PAID" || !charge.paidAt) {
      throw new ConflictException("Só é possível estornar cobrança paga");
    }
    // Regra de negocio: uma unica solicitacao manual ativa. Estornos parciais
    // distintos vindos do gateway continuam preservados no historico.
    if (charge.refunds.some((refund) => refund.status !== "FAILED")) {
      throw new ConflictException("Esta cobrança já tem estorno registrado");
    }
    if (!charge.asaasPaymentId) {
      throw new BadRequestException("Cobrança sem pagamento no gateway");
    }

    const preview = computeRefund(charge.paidAt, charge.amountCents);

    // Retry reutiliza o registro FAILED: nunca cria outra linha para a mesma operacao.
    const failedRefund = charge.refunds.find((refund) => refund.status === "FAILED");

    const refund =
      failedRefund ??
      (await db.refund.create({
        data: {
          chargeId: charge.id,
          amountCents: preview.refundableCents,
          reason: input.reason,
          status: "PROCESSING",
          requestedByUserId: actorUserId,
        },
        select: { id: true },
      }));

    try {
      if (failedRefund) {
        // Resultado anterior incerto: consulta o gateway ANTES de outro POST.
        const payment = await this.asaas.getPayment(charge.asaasPaymentId);
        const done = (payment.refunds ?? []).filter((item) => item.status === "DONE" && item.id);

        if (done.length > 0) {
          const totalCents = done.reduce((acc, item) => acc + Math.round(item.value * 100), 0);
          const status = refundChargeStatus(totalCents, charge.amountCents) ?? "REFUNDED";

          await db.$transaction([
            db.refund.update({
              where: { id: refund.id },
              data: {
                status: "DONE",
                asaasRefundId: done[done.length - 1]?.id ?? null,
                amountCents: totalCents,
                completedAt: new Date(),
                error: null,
              },
            }),
            db.charge.update({ where: { id: charge.id }, data: { status } }),
          ]);

          await this.audit.record({
            actorUserId,
            action: "CHARGE_REFUNDED",
            entity: "Charge",
            entityId: charge.id,
            before: { status: "PAID" },
            after: { status, refundedCents: totalCents, reconciled: true, reason: input.reason },
            ip,
          });

          return { ...preview, status: "DONE" };
        }
      }

      const result = await this.asaas.refundPayment(
        charge.asaasPaymentId,
        centsToDecimal(preview.refundableCents),
      );

      // Resposta PENDING nao prova devolucao: webhook/item DONE conclui depois.
      if (result.status !== "DONE") {
        await db.refund.update({
          where: { id: refund.id },
          data: { status: "PROCESSING", asaasRefundId: result.id ?? null, error: null },
        });

        return { ...preview, status: "PROCESSING" };
      }

      const status = refundChargeStatus(preview.refundableCents, charge.amountCents) ?? "REFUNDED";

      await db.$transaction([
        db.refund.update({
          where: { id: refund.id },
          data: { status: "DONE", asaasRefundId: result.id, completedAt: new Date(), error: null },
        }),
        db.charge.update({
          where: { id: charge.id },
          data: { status },
        }),
      ]);

      await this.audit.record({
        actorUserId,
        action: "CHARGE_REFUNDED",
        entity: "Charge",
        entityId: charge.id,
        before: { status: "PAID" },
        after: {
          status,
          refundedCents: preview.refundableCents,
          retainedCents: preview.retainedCents,
          reason: input.reason,
        },
        ip,
      });

      return { ...preview, status: "DONE" };
    } catch (error) {
      // Gateway falhou: a cobrança continua PAGA e o estorno fica como falha.
      await db.refund.update({
        where: { id: refund.id },
        data: {
          status: "FAILED",
          error: error instanceof Error ? error.message : "Erro desconhecido",
        },
      });

      throw new BadRequestException(
        "O Asaas não confirmou o estorno. A cobrança continua como paga.",
      );
    }
  }
}
