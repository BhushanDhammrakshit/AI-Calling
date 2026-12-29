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
  it('aggregates calls and users by tenant and excludes deleted users', async () => {
    const prisma = {
      tenant: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'tenant-1', name: 'One', slug: 'one', accountType: 'BUSINESS', status: 'ACTIVE', createdAt: new Date() },
          { id: 'tenant-2', name: 'Two', slug: 'two', accountType: 'DEVELOPER_API', status: 'ACTIVE', createdAt: new Date() },
        ]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'user-1',
          name: 'Admin',
          email: 'admin@example.test',
          status: 'ACTIVE',
          createdAt: new Date(),
          role: { name: 'Super Admin' },
          tenant: { id: 'tenant-1', name: 'One' },
        }]),
      },
      call: {
        groupBy: jest.fn().mockResolvedValue([
          { tenantId: 'tenant-1', _count: { _all: 2 }, _sum: { durationSeconds: 90 } },
        ]),
      },
      audioTestCall: {
        groupBy: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;
    const service = new AdminService(prisma);

    const result = await service.overview();

    expect(result.summary).toMatchObject({ tenantCount: 2, userCount: 1, activeUserCount: 1, callCount: 2, callDurationSeconds: 90 });
    expect(result.tenants[0]).toMatchObject({ id: 'tenant-1', userCount: 1, activeUserCount: 1, callCount: 2, callDurationSeconds: 90 });
    expect(result.tenants[1]).toMatchObject({ id: 'tenant-2', userCount: 0, callCount: 0, callDurationSeconds: 0 });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { deletedAt: null, status: { not: 'DELETED' } },
    }));
  });
});
