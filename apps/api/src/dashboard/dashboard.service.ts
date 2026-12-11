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
    const now = new Date();
    const periodStart = new Date(now);
    periodStart.setUTCDate(periodStart.getUTCDate() - 29);
    periodStart.setUTCHours(0, 0, 0, 0);

    const [calls, campaigns] = await Promise.all([
      this.prisma.call.findMany({
        where: { tenantId, createdAt: { gte: periodStart } },
        select: {
          createdAt: true,
          status: true,
          outcomeType: true,
          durationSeconds: true,
          campaignId: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.campaign.findMany({
        where: { tenantId },
        select: {
          id: true,
          name: true,
          status: true,
          calls: {
            select: { status: true, outcomeType: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const daily = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(periodStart);
      date.setUTCDate(date.getUTCDate() + index);
      const key = date.toISOString().slice(0, 10);
      const dayCalls = calls.filter((call) => call.createdAt.toISOString().slice(0, 10) === key);
      return {
        date: key,
        calls: dayCalls.length,
        completed: dayCalls.filter((call) => call.status === 'COMPLETED').length,
        failed: dayCalls.filter((call) => ['FAILED', 'BUSY', 'NO_ANSWER'].includes(call.status)).length,
      };
    });

    const statusCounts = calls.reduce<Record<string, number>>((counts, call) => {
      counts[call.status] = (counts[call.status] ?? 0) + 1;
      return counts;
    }, {});
    const outcomeCounts = calls.reduce<Record<string, number>>((counts, call) => {
      if (call.outcomeType) counts[call.outcomeType] = (counts[call.outcomeType] ?? 0) + 1;
      return counts;
    }, {});
    const completed = statusCounts.COMPLETED ?? 0;
    const failed = (statusCounts.FAILED ?? 0) + (statusCounts.BUSY ?? 0) + (statusCounts.NO_ANSWER ?? 0);
    const answered = completed + (statusCounts.IN_PROGRESS ?? 0);
    const durations = calls
      .map((call) => call.durationSeconds)
      .filter((duration): duration is number => duration !== null && duration >= 0);
    const failureRate = calls.length ? (failed / calls.length) * 100 : 0;

    return {
      periodStart: periodStart.toISOString(),
      periodEnd: now.toISOString(),
      daily,
      statusCounts,
      outcomeCounts,
      successRate: calls.length ? Math.round((completed / calls.length) * 100) : 0,
      answerRate: calls.length ? Math.round((answered / calls.length) * 100) : 0,
      averageDurationSeconds: durations.length
        ? Math.round(durations.reduce((total, duration) => total + duration, 0) / durations.length)
        : 0,
      providerCallHealth: {
        status: failureRate <= 10 ? 'HEALTHY' : failureRate <= 25 ? 'DEGRADED' : 'CRITICAL',
        failureRate: Math.round(failureRate * 10) / 10,
        failedCalls: failed,
        totalCalls: calls.length,
      },
      campaignPerformance: campaigns.map((campaign) => {
        const completedCalls = campaign.calls.filter((call) => call.status === 'COMPLETED').length;
        const failedCalls = campaign.calls.filter((call) =>
          ['FAILED', 'BUSY', 'NO_ANSWER'].includes(call.status)
        ).length;
        return {
          id: campaign.id,
          name: campaign.name,
          status: campaign.status,
          recipients: campaign.calls.length,
          completedCalls,
          failedCalls,
          successRate: campaign.calls.length
            ? Math.round((completedCalls / campaign.calls.length) * 100)
            : 0,
        };
      }),
    };
  }

  async paymentAnalytics(tenantId: string) {
    const now = new Date();
    const [commitments, followUps, pendingAmount] = await Promise.all([
      this.prisma.paymentCommitment.findMany({
        where: { tenantId },
        select: { amount: true, status: true, promisedAt: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.followUp.findMany({
        where: { tenantId },
        select: { dueAt: true, status: true },
      }),
      this.prisma.customer.aggregate({
        where: {
          tenantId,
          archivedAt: null,
          paymentStatus: { in: ['PENDING', 'PROMISE_TO_PAY', 'AWAITING_VERIFICATION'] },
        },
        _sum: { pendingAmount: true },
      }),
    ]);

    const statusCounts = commitments.reduce<Record<string, number>>((counts, commitment) => {
      counts[commitment.status] = (counts[commitment.status] ?? 0) + 1;
      return counts;
    }, {});
    const paidAmount = commitments
      .filter((commitment) => commitment.status === 'PAID')
      .reduce((total, commitment) => total + commitment.amount.toNumber(), 0);
    const pendingAmountCommitted = commitments
      .filter((commitment) => commitment.status === 'PENDING')
      .reduce((total, commitment) => total + commitment.amount.toNumber(), 0);

    const monthly = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (5 - index), 1));
      const nextMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
      const monthCommitments = commitments.filter((commitment) =>
        commitment.createdAt >= date && commitment.createdAt < nextMonth
      );
      return {
        month: date.toISOString().slice(0, 7),
        commitments: monthCommitments.length,
        amount: monthCommitments.reduce((total, commitment) => total + commitment.amount.toNumber(), 0),
        paid: monthCommitments
          .filter((commitment) => commitment.status === 'PAID')
          .reduce((total, commitment) => total + commitment.amount.toNumber(), 0),
      };
    });

    return {
      statusCounts,
      paidAmount,
      pendingAmountCommitted,
      customerPendingAmount: pendingAmount._sum.pendingAmount?.toNumber() ?? 0,
      overdueCommitments: commitments.filter((commitment) =>
        commitment.status === 'PENDING' && commitment.promisedAt < now
      ).length,
      overdueFollowUps: followUps.filter((followUp) =>
        followUp.status === 'PENDING' && followUp.dueAt < now
      ).length,
      upcomingFollowUps: followUps.filter((followUp) =>
        followUp.status === 'PENDING' && followUp.dueAt >= now
      ).length,
      monthly,
    };
  }
}
