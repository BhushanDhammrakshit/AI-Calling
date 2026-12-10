import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(tenantId: string) {
    const [totalCustomers, pendingCustomers, awaitingVerification] = await Promise.all([
      this.prisma.customer.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.customer.count({ where: { tenantId, archivedAt: null, paymentStatus: 'PENDING' } }),
      this.prisma.customer.count({ where: { tenantId, archivedAt: null, paymentStatus: 'AWAITING_VERIFICATION' } }),
    ]);
    return {
      totalCustomers,
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      answeredCalls: 0,
      pendingCalls: 0,
      paymentCommitments: 0,
      paymentsAwaitingVerification: awaitingVerification,
      scheduledFollowUps: 0,
      totalPendingAmount: '0',
      callingSuccessRate: 0,
      monthlyUsage: 0,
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
