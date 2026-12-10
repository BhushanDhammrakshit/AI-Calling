import { PrismaService } from '../src/prisma/prisma.service';
import { TenantAwarePrisma } from '../src/tenants/tenant-aware.service';

describe('TenantAwarePrisma', () => {
  it('always scopes customer reads and archives to the tenant', async () => {
    const mockPrisma = {
      customer: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
        update: jest.fn(),
      },
    };

    const tenantPrisma = new TenantAwarePrisma(mockPrisma as unknown as PrismaService);
    const service = tenantPrisma.customers('tenant-a');

    await service.findMany({ where: { customerName: 'ACME' } });
    await service.findUnique('customer-b');
    await service.archive('customer-b');
    await service.createMany([{ customerName: 'First', mobileNumber: '+919876543210' }]);

    expect(mockPrisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { customerName: 'ACME', tenantId: 'tenant-a' },
      }),
    );
    expect(mockPrisma.customer.findFirst).toHaveBeenCalledWith({
      where: { id: 'customer-b', tenantId: 'tenant-a', archivedAt: null },
    });
    expect(mockPrisma.customer.updateMany).toHaveBeenCalledWith({
      where: { id: 'customer-b', tenantId: 'tenant-a', archivedAt: null },
      data: expect.objectContaining({ archivedAt: expect.any(Date) }),
    });
    expect(mockPrisma.customer.createMany).toHaveBeenCalledWith({
      data: [{ customerName: 'First', mobileNumber: '+919876543210', tenantId: 'tenant-a' }],
    });
  });
});
