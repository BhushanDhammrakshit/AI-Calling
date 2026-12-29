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
});

describe('AdminService', () => {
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
