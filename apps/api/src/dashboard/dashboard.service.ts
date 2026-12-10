import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(tenantId: string) {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [totalCustomers, pendingCustomers, awaitingVerification, totalCalls, successfulCalls, failedCalls, answeredCalls, pendingCalls, paymentCommitments, scheduledFollowUps, pendingAmount, monthlyUsage] = await Promise.all([
      this.prisma.customer.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.customer.count({ where: { tenantId, archivedAt: null, paymentStatus: 'PENDING' } }),
      this.prisma.customer.count({ where: { tenantId, archivedAt: null, paymentStatus: 'AWAITING_VERIFICATION' } }),
      this.prisma.call.count({ where: { tenantId } }),
      this.prisma.call.count({ where: { tenantId, status: 'COMPLETED' } }),
      this.prisma.call.count({ where: { tenantId, status: { in: ['FAILED', 'BUSY', 'NO_ANSWER'] } } }),
      this.prisma.call.count({ where: { tenantId, status: { in: ['IN_PROGRESS', 'COMPLETED'] } } }),
      this.prisma.call.count({ where: { tenantId, status: { in: ['QUEUED', 'INITIATED', 'RINGING'] } } }),
      this.prisma.paymentCommitment.count({ where: { tenantId, status: 'PENDING' } }),
      this.prisma.followUp.count({ where: { tenantId, status: 'PENDING', dueAt: { gte: now } } }),
      this.prisma.customer.aggregate({
        where: {
          tenantId,
          archivedAt: null,
          paymentStatus: { in: ['PENDING', 'PROMISE_TO_PAY', 'AWAITING_VERIFICATION'] },
        },
        _sum: { pendingAmount: true },
      }),
      this.prisma.call.count({ where: { tenantId, createdAt: { gte: monthStart } } }),
    ]);
    return {
      totalCustomers,
      totalCalls,
      successfulCalls,
      failedCalls,
      answeredCalls,
      pendingCalls,
      paymentCommitments,
      paymentsAwaitingVerification: awaitingVerification,
      scheduledFollowUps,
      totalPendingAmount: pendingAmount._sum.pendingAmount?.toString() ?? '0',
      callingSuccessRate: totalCalls ? Math.round((successfulCalls / totalCalls) * 100) : 0,
      monthlyUsage,
      pendingCustomers,
    };
  }

  async callAnalytics(tenantId: string) {
    await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    return { daily: [], weekly: [], monthly: [] };
  }

  async paymentAnalytics(tenantId: string) {
    await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    return { campaignPerformance: [], languageStatistics: [], trends: [] };
  }
}
