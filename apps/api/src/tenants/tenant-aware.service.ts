import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TenantAwarePrisma {
  constructor(private readonly prisma: PrismaService) {}

  customers(tenantId: string) {
    return {
      count: (args: Parameters<typeof this.prisma.customer.count>[0] = {}) =>
        this.prisma.customer.count({
          ...args,
          where: { ...(args.where ?? {}), tenantId },
        }),
      findMany: (args: Parameters<typeof this.prisma.customer.findMany>[0] = {}) =>
        this.prisma.customer.findMany({
          ...args,
          where: { ...(args.where ?? {}), tenantId },
        }),
      findUnique: (id: string) =>
        this.prisma.customer.findFirst({ where: { id, tenantId, archivedAt: null } }),
      create: (data: Omit<Prisma.CustomerUncheckedCreateInput, 'tenantId'>) =>
        this.prisma.customer.create({ data: { ...data, tenantId } }),
      createMany: (data: Omit<Prisma.CustomerCreateManyInput, 'tenantId'>[]) =>
        this.prisma.customer.createMany({
          data: data.map((customer) => ({ ...customer, tenantId })),
        }),
      update: async (id: string, data: Parameters<typeof this.prisma.customer.update>[0]['data']) =>
        this.prisma.customer.updateMany({
          where: { id, tenantId, archivedAt: null },
          data,
        }).then(async (result) => {
          if (result.count !== 1) return null;
          return this.prisma.customer.findFirst({ where: { id, tenantId } });
        }),
      archive: (id: string) =>
        this.prisma.customer.updateMany({
          where: { id, tenantId, archivedAt: null },
          data: { archivedAt: new Date() },
        }),
    };
  }
}
