import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const CALLS_PAGE_SIZE = 25;

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async tenantCalls(tenantId: string, type: string, page: number) {
    if (type !== 'business' && type !== 'test') {
      throw new BadRequestException('Call type must be business or test');
    }
    if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) {
      throw new BadRequestException('Page must be a positive integer');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true, accountType: true },
    });
    if (!tenant) throw new NotFoundException('Account not found');

    const where = { tenantId };
    const skip = (page - 1) * CALLS_PAGE_SIZE;
    const [total, calls] = type === 'business'
      ? await Promise.all([
        this.prisma.call.count({ where }),
        this.prisma.call.findMany({
          where,
          skip,
          take: CALLS_PAGE_SIZE,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            createdAt: true,
            initiatedAt: true,
            startedAt: true,
            endedAt: true,
            durationSeconds: true,
            providerCallId: true,
            outcome: true,
            outcomeType: true,
            outcomeAt: true,
            summary: true,
            attempt: true,
            customer: { select: { customerName: true, mobileNumber: true } },
            campaign: { select: { id: true, name: true } },
          },
        }),
      ])
      : await Promise.all([
        this.prisma.audioTestCall.count({ where }),
        this.prisma.audioTestCall.findMany({
          where,
          skip,
          take: CALLS_PAGE_SIZE,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            phoneNumber: true,
            position: true,
            status: true,
            providerRequestId: true,
            providerCallId: true,
            statusDetail: true,
            initiatedAt: true,
            answeredAt: true,
            endedAt: true,
            durationSeconds: true,
            createdAt: true,
            updatedAt: true,
            batch: {
              select: {
                id: true,
                status: true,
                totalCalls: true,
                createdByUserId: true,
                createdAt: true,
                startedAt: true,
                completedAt: true,
                apiKey: { select: { name: true, keyPrefix: true } },
                audioAsset: { select: { fileName: true } },
              },
            },
            events: {
              orderBy: { createdAt: 'asc' },
              select: { eventType: true, detail: true, createdAt: true },
            },
          },
        }),
      ]);

    return {
      tenant,
      type,
      page,
      pageSize: CALLS_PAGE_SIZE,
      total,
      calls,
    };
  }

  async overview() {
    const [tenants, users, calls, audioTestCalls] = await Promise.all([
      this.prisma.tenant.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
          accountType: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.findMany({
        where: { deletedAt: null, status: { not: 'DELETED' } },
        select: {
          id: true,
          name: true,
          email: true,
          status: true,
          createdAt: true,
          role: { select: { name: true } },
          tenant: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.call.groupBy({
        by: ['tenantId'],
        _count: { _all: true },
        _sum: { durationSeconds: true },
      }),
      this.prisma.audioTestCall.groupBy({
        by: ['tenantId'],
        _count: { _all: true },
        _sum: { durationSeconds: true },
      }),
    ]);
    const audioTestCallsByBatch = await this.prisma.audioTestCall.groupBy({
      by: ['batchId'],
      _count: { _all: true },
      _sum: { durationSeconds: true },
      _max: { initiatedAt: true },
    });
    const audioTestBatches = audioTestCallsByBatch.length > 0
      ? await this.prisma.audioTestBatch.findMany({
        where: { id: { in: audioTestCallsByBatch.map((usage) => usage.batchId) } },
        select: { id: true, createdByUserId: true },
      })
      : [];

    const callUsage = new Map(calls.map((usage) => [
      usage.tenantId,
      { count: usage._count._all, seconds: usage._sum.durationSeconds ?? 0 },
    ]));
    const audioTestUsage = new Map(audioTestCalls.map((usage) => [
      usage.tenantId,
      { count: usage._count._all, seconds: usage._sum.durationSeconds ?? 0 },
    ]));
    const batchOwners = new Map(audioTestBatches.map((batch) => [batch.id, batch.createdByUserId]));
    const userAudioTestUsage = new Map<string, { count: number; seconds: number; lastCallAt: Date | null }>();
    for (const usage of audioTestCallsByBatch) {
      const userId = batchOwners.get(usage.batchId);
      if (!userId) continue;
      const userUsage = userAudioTestUsage.get(userId) ?? { count: 0, seconds: 0, lastCallAt: null };
      userUsage.count += usage._count._all;
      userUsage.seconds += usage._sum.durationSeconds ?? 0;
      const latestCallAt = usage._max.initiatedAt;
      if (latestCallAt && (!userUsage.lastCallAt || latestCallAt > userUsage.lastCallAt)) {
        userUsage.lastCallAt = latestCallAt;
      }
      userAudioTestUsage.set(userId, userUsage);
    }
    const userCounts = new Map<string, { total: number; active: number }>();
    for (const user of users) {
      const count = userCounts.get(user.tenant.id) ?? { total: 0, active: 0 };
      count.total += 1;
      if (user.status === 'ACTIVE') count.active += 1;
      userCounts.set(user.tenant.id, count);
    }

    const tenantUsage = tenants.map((tenant) => {
      const tenantUsers = userCounts.get(tenant.id) ?? { total: 0, active: 0 };
      const tenantCalls = callUsage.get(tenant.id) ?? { count: 0, seconds: 0 };
      const tenantAudioTests = audioTestUsage.get(tenant.id) ?? { count: 0, seconds: 0 };
      return {
        ...tenant,
        userCount: tenantUsers.total,
        activeUserCount: tenantUsers.active,
        callCount: tenantCalls.count,
        callDurationSeconds: tenantCalls.seconds,
        audioTestCallCount: tenantAudioTests.count,
        audioTestDurationSeconds: tenantAudioTests.seconds,
      };
    });

    return {
      summary: {
        tenantCount: tenants.length,
        userCount: users.length,
        activeUserCount: users.filter((user) => user.status === 'ACTIVE').length,
        callCount: calls.reduce((total, usage) => total + usage._count._all, 0),
        callDurationSeconds: calls.reduce((total, usage) => total + (usage._sum.durationSeconds ?? 0), 0),
        audioTestCallCount: audioTestCalls.reduce((total, usage) => total + usage._count._all, 0),
        audioTestDurationSeconds: audioTestCalls.reduce((total, usage) => total + (usage._sum.durationSeconds ?? 0), 0),
      },
      tenants: tenantUsage,
      users: users.map((user) => {
        const usage = userAudioTestUsage.get(user.id);
        return {
          ...user,
          audioTestCallCount: usage?.count ?? 0,
          audioTestDurationSeconds: usage?.seconds ?? 0,
          lastAudioTestCallAt: usage?.lastCallAt ?? null,
        };
      }),
    };
  }
}
