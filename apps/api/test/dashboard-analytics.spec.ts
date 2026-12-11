import { DashboardService } from '../src/dashboard/dashboard.service';

describe('DashboardService analytics', () => {
  it('returns real tenant-scoped call status and campaign health analytics', async () => {
    const prisma = {
      call: {
        findMany: jest.fn().mockResolvedValue([
          {
            createdAt: new Date(),
            status: 'COMPLETED',
            outcomeType: 'PROMISE_TO_PAY',
            durationSeconds: 90,
            campaignId: 'campaign-1',
          },
          {
            createdAt: new Date(),
            status: 'NO_ANSWER',
            outcomeType: 'NO_RESPONSE',
            durationSeconds: null,
            campaignId: 'campaign-1',
          },
        ]),
      },
      campaign: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'campaign-1',
            name: 'Collections',
            status: 'COMPLETED',
            calls: [
              { status: 'COMPLETED', outcomeType: 'PROMISE_TO_PAY' },
              { status: 'NO_ANSWER', outcomeType: 'NO_RESPONSE' },
            ],
          },
        ]),
      },
    };
    const service = new DashboardService(prisma as never);

    const result = await service.callAnalytics('tenant-1');

    expect(prisma.call.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', createdAt: { gte: expect.any(Date) } },
    }));
    expect(result.statusCounts).toEqual({ COMPLETED: 1, NO_ANSWER: 1 });
    expect(result.outcomeCounts).toEqual({ PROMISE_TO_PAY: 1, NO_RESPONSE: 1 });
    expect(result.successRate).toBe(50);
    expect(result.providerCallHealth.failureRate).toBe(50);
    expect(result.campaignPerformance[0]).toEqual(expect.objectContaining({
      recipients: 2,
      completedCalls: 1,
      failedCalls: 1,
      successRate: 50,
    }));
  });

  it('returns real payment and follow-up reporting', async () => {
    const prisma = {
      paymentCommitment: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: { toNumber: () => 1000 },
            status: 'PAID',
            promisedAt: new Date('2026-12-10T10:00:00.000Z'),
            createdAt: new Date(),
          },
          {
            amount: { toNumber: () => 2500 },
            status: 'PENDING',
            promisedAt: new Date('2020-01-01T10:00:00.000Z'),
            createdAt: new Date(),
          },
        ]),
      },
      followUp: {
        findMany: jest.fn().mockResolvedValue([
          { dueAt: new Date('2020-01-01T10:00:00.000Z'), status: 'PENDING' },
          { dueAt: new Date('2099-01-01T10:00:00.000Z'), status: 'PENDING' },
        ]),
      },
      customer: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { pendingAmount: { toNumber: () => 7500 } },
        }),
      },
    };
    const service = new DashboardService(prisma as never);

    const result = await service.paymentAnalytics('tenant-1');

    expect(result.paidAmount).toBe(1000);
    expect(result.pendingAmountCommitted).toBe(2500);
    expect(result.customerPendingAmount).toBe(7500);
    expect(result.overdueCommitments).toBe(1);
    expect(result.overdueFollowUps).toBe(1);
    expect(result.upcomingFollowUps).toBe(1);
  });
});
