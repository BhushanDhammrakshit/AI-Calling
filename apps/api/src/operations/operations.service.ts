import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateCommitmentDto,
  CreateFollowUpDto,
  UpdateCommitmentDto,
  UpdateFollowUpDto,
} from './dto/operation.dto';

@Injectable()
export class OperationsService {
  constructor(private readonly prisma: PrismaService) {}

  findFollowUps(tenantId: string) {
    return this.prisma.followUp.findMany({
      where: { tenantId },
      include: {
        customer: { select: { id: true, customerName: true, mobileNumber: true } },
        call: { select: { id: true, outcome: true, outcomeType: true, summary: true } },
      },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
      take: 200,
    });
  }

  findCommitments(tenantId: string) {
    return this.prisma.paymentCommitment.findMany({
      where: { tenantId },
      include: {
        customer: { select: { id: true, customerName: true, mobileNumber: true } },
        call: { select: { id: true, outcome: true, outcomeType: true, summary: true } },
      },
      orderBy: [{ status: 'asc' }, { promisedAt: 'desc' }],
      take: 200,
    });
  }

  async createFollowUp(tenantId: string, dto: CreateFollowUpDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: dto.customerId, tenantId, archivedAt: null },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    await this.assertRelatedCall(tenantId, dto.callId, dto.customerId);

    const followUp = await this.prisma.followUp.create({
      data: {
        tenantId,
        customerId: dto.customerId,
        callId: dto.callId,
        dueAt: new Date(dto.dueAt),
        note: dto.note,
      },
    });
    const earliest = await this.prisma.followUp.findFirst({
      where: { tenantId, customerId: dto.customerId, status: 'PENDING' },
      orderBy: { dueAt: 'asc' },
      select: { dueAt: true },
    });
    await this.prisma.customer.updateMany({
      where: { id: dto.customerId, tenantId },
      data: { nextFollowUpDate: earliest?.dueAt ?? null },
    });
    return followUp;
  }

  async updateFollowUp(tenantId: string, id: string, dto: UpdateFollowUpDto) {
    const current = await this.prisma.followUp.findFirst({ where: { id, tenantId } });
    if (!current) throw new NotFoundException('Follow-up not found');

    const followUp = await this.prisma.followUp.update({
      where: { id: current.id },
      data: { status: dto.status },
    });
    const earliest = await this.prisma.followUp.findFirst({
      where: { tenantId, customerId: current.customerId, status: 'PENDING' },
      orderBy: { dueAt: 'asc' },
      select: { dueAt: true },
    });
    await this.prisma.customer.updateMany({
      where: { id: current.customerId, tenantId },
      data: { nextFollowUpDate: earliest?.dueAt ?? null },
    });
    return followUp;
  }

  async createCommitment(tenantId: string, dto: CreateCommitmentDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: dto.customerId, tenantId, archivedAt: null },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    await this.assertRelatedCall(tenantId, dto.callId, dto.customerId);

    return this.prisma.$transaction(async (tx) => {
      const commitment = await tx.paymentCommitment.create({
        data: {
          tenantId,
          customerId: dto.customerId,
          callId: dto.callId,
          amount: dto.amount,
          promisedAt: new Date(dto.promisedAt),
        },
      });
      await tx.customer.updateMany({
        where: { id: dto.customerId, tenantId },
        data: { paymentStatus: 'PROMISE_TO_PAY' },
      });
      return commitment;
    });
  }

  async updateCommitment(tenantId: string, id: string, dto: UpdateCommitmentDto) {
    const current = await this.prisma.paymentCommitment.findFirst({ where: { id, tenantId } });
    if (!current) throw new NotFoundException('Payment commitment not found');

    return this.prisma.$transaction(async (tx) => {
      const commitment = await tx.paymentCommitment.update({
        where: { id: current.id },
        data: { status: dto.status },
      });
      if (dto.status === 'PAID') {
        await tx.customer.updateMany({
          where: { id: current.customerId, tenantId },
          data: { paymentStatus: 'PAID' },
        });
      }
      return commitment;
    });
  }

  private async assertRelatedCall(tenantId: string, callId: string | undefined, customerId: string) {
    if (!callId) return;
    const call = await this.prisma.call.findFirst({
      where: { id: callId, tenantId, customerId },
      select: { id: true },
    });
    if (!call) throw new NotFoundException('Call not found for this customer');
  }
}
