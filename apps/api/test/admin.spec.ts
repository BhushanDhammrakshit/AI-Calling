import { ForbiddenException } from '@nestjs/common';
import { AdminController } from '../src/admin/admin.controller';
import { AdminService } from '../src/admin/admin.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('AdminController', () => {
  it('requires the Super Admin role and admin permission', () => {
    const service = { overview: jest.fn() };
    const controller = new AdminController(service as never);

    expect(() => controller.overview({
      user: { role: 'Business Owner', permissions: ['admin:*'] },
    } as never)).toThrow(ForbiddenException);
    expect(() => controller.overview({
      user: { role: 'Super Admin', permissions: [] },
    } as never)).toThrow(ForbiddenException);
    expect(service.overview).not.toHaveBeenCalled();
  });

  it('serves platform usage to an authorized Super Admin', () => {
    const service = { overview: jest.fn().mockReturnValue({ tenants: [] }) };
    const controller = new AdminController(service as never);

    expect(controller.overview({
      user: { role: 'Super Admin', permissions: ['admin:*'] },
    } as never)).toEqual({ tenants: [] });
    expect(service.overview).toHaveBeenCalledTimes(1);
  });

  it('only serves tenant call details to an authorized Super Admin', () => {
    const service = { tenantCalls: jest.fn().mockReturnValue({ calls: [] }) };
    const controller = new AdminController(service as never);
    const request = { user: { role: 'Super Admin', permissions: ['admin:*'] } };

    expect(() => controller.tenantCalls({
      user: { role: 'Business Owner', permissions: ['admin:*'] },
    } as never, 'tenant-1')).toThrow(ForbiddenException);
    expect(controller.tenantCalls(request as never, 'tenant-1', 'test', '2')).toEqual({ calls: [] });
    expect(service.tenantCalls).toHaveBeenCalledWith('tenant-1', 'test', 2);
  });
});

describe('AdminService', () => {
  it('returns paginated business-call details scoped to the requested account', async () => {
    const tenant = { id: 'tenant-1', name: 'DigiDrugs', slug: 'digidrugs', accountType: 'DEVELOPER_API' };
    const prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue(tenant) },
      call: {
        count: jest.fn().mockResolvedValue(26),
        findMany: jest.fn().mockResolvedValue([{ id: 'call-1', status: 'COMPLETED', durationSeconds: 62 }]),
      },
    } as unknown as PrismaService;
    const service = new AdminService(prisma);

    const result = await service.tenantCalls('tenant-1', 'business', 2);

    expect(result).toMatchObject({ tenant, type: 'business', page: 2, pageSize: 25, total: 26 });
    expect(prisma.call.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
    expect(prisma.call.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1' },
      skip: 25,
      take: 25,
      orderBy: { createdAt: 'desc' },
    }));
  });

  it('returns test-call timestamps, provider details, and events for the requested account', async () => {
    const tenant = { id: 'tenant-1', name: 'DigiDrugs', slug: 'digidrugs', accountType: 'DEVELOPER_API' };
    const testCall = { id: 'test-1', status: 'COMPLETED', durationSeconds: 62, events: [{ eventType: 'COMPLETED' }] };
    const prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue(tenant) },
      audioTestCall: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([testCall]),
      },
    } as unknown as PrismaService;
    const service = new AdminService(prisma);

    const result = await service.tenantCalls('tenant-1', 'test', 1);

    expect(result).toMatchObject({ tenant, type: 'test', page: 1, pageSize: 25, total: 1, calls: [testCall] });
    expect(prisma.audioTestCall.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
    expect(prisma.audioTestCall.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1' },
      skip: 0,
      take: 25,
      orderBy: { createdAt: 'desc' },
      select: expect.objectContaining({ events: expect.any(Object), batch: expect.any(Object), initiatedAt: true }),
    }));
  });

  it('rejects invalid call types and page numbers', async () => {
    const service = new AdminService({} as PrismaService);

    await expect(service.tenantCalls('tenant-1', 'all', 1)).rejects.toThrow('Call type must be business or test');
    await expect(service.tenantCalls('tenant-1', 'test', 0)).rejects.toThrow('Page must be a positive integer');
  });

  it('aggregates tenant usage and attributes audio test calls to their batch creator', async () => {
    const lastInitiatedAt = new Date('2026-12-29T10:30:00.000Z');
    const prisma = {
      tenant: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'tenant-1', name: 'One', slug: 'one', accountType: 'BUSINESS', status: 'ACTIVE', createdAt: new Date() },
          { id: 'tenant-2', name: 'Two', slug: 'two', accountType: 'DEVELOPER_API', status: 'ACTIVE', createdAt: new Date() },
        ]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'user-1',
            name: 'Admin',
            email: 'admin@example.test',
            status: 'ACTIVE',
            createdAt: new Date(),
            role: { name: 'Super Admin' },
            tenant: { id: 'tenant-1', name: 'One' },
          },
          {
            id: 'user-2',
            name: 'Member',
            email: 'member@example.test',
            status: 'ACTIVE',
            createdAt: new Date(),
            role: { name: 'Caller' },
            tenant: { id: 'tenant-1', name: 'One' },
          },
          {
            id: 'user-3',
            name: 'No test usage',
            email: 'unused@example.test',
            status: 'ACTIVE',
            createdAt: new Date(),
            role: { name: 'Caller' },
            tenant: { id: 'tenant-1', name: 'One' },
          },
        ]),
      },
      call: {
        groupBy: jest.fn().mockResolvedValue([
          { tenantId: 'tenant-1', _count: { _all: 2 }, _sum: { durationSeconds: 90 } },
        ]),
      },
      audioTestCall: {
        groupBy: jest.fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            { batchId: 'batch-1', _count: { _all: 2 }, _sum: { durationSeconds: 180 }, _max: { initiatedAt: lastInitiatedAt } },
            { batchId: 'batch-2', _count: { _all: 1 }, _sum: { durationSeconds: 45 }, _max: { initiatedAt: null } },
          ]),
      },
      audioTestBatch: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'batch-1', createdByUserId: 'user-1' },
          { id: 'batch-2', createdByUserId: 'user-2' },
        ]),
      },
    } as unknown as PrismaService;
    const service = new AdminService(prisma);

    const result = await service.overview();

    expect(result.summary).toMatchObject({ tenantCount: 2, userCount: 3, activeUserCount: 3, callCount: 2, callDurationSeconds: 90 });
    expect(result.tenants[0]).toMatchObject({ id: 'tenant-1', userCount: 3, activeUserCount: 3, callCount: 2, callDurationSeconds: 90 });
    expect(result.tenants[1]).toMatchObject({ id: 'tenant-2', userCount: 0, callCount: 0, callDurationSeconds: 0 });
    expect(result.users[0]).toMatchObject({
      id: 'user-1',
      audioTestCallCount: 2,
      audioTestDurationSeconds: 180,
      lastAudioTestCallAt: lastInitiatedAt,
    });
    expect(result.users[1]).toMatchObject({
      id: 'user-2',
      audioTestCallCount: 1,
      audioTestDurationSeconds: 45,
      lastAudioTestCallAt: null,
    });
    expect(result.users[2]).toMatchObject({
      id: 'user-3',
      audioTestCallCount: 0,
      audioTestDurationSeconds: 0,
      lastAudioTestCallAt: null,
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { deletedAt: null, status: { not: 'DELETED' } },
    }));
  });
});
