import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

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
