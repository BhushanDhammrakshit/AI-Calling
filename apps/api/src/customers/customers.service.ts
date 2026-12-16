import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TenantAwarePrisma } from '../tenants/tenant-aware.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { ListCustomersDto } from './dto/list-customers.dto';

@Injectable()
export class CustomersService {
  constructor(private readonly tenantPrisma: TenantAwarePrisma) {}

  async findAll(tenantId: string, dto: ListCustomersDto) {
    const page = dto.page ?? 1;
    const pageSize = dto.pageSize ?? 25;
    const search = dto.search?.trim();
    const where: Prisma.CustomerWhereInput = search
      ? {
          OR: [
            { customerName: { contains: search, mode: 'insensitive' } },
            { mobileNumber: { contains: search } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};

    const [items, total] = await Promise.all([
      this.tenantPrisma.customers(tenantId).findMany({
        where: { ...where, archivedAt: null },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.tenantPrisma.customers(tenantId).count({
        where: { ...where, archivedAt: null },
      }),
    ]);
    return { items,     total, page, pageSize };
  }

  async findOne(tenantId: string, id: string) {
    const customer = await this.tenantPrisma.customers(tenantId).findUnique(id);
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async create(tenantId: string, dto: CreateCustomerDto) {
    return this.tenantPrisma.customers(tenantId).create({
      customerName: dto.customerName,
      mobileNumber: dto.mobileNumber,
      email: dto.email,
      preferredLanguage: dto.preferredLanguage,
      contractNumber: dto.contractNumber,
      contractAmount: dto.contractAmount,
      purchaseDescription: dto.purchaseDescription,
      pendingAmount: dto.pendingAmount,
      dueDate: dto.dueDate === null ? null : dto.dueDate ? new Date(dto.dueDate) : undefined,
      paymentStatus: dto.paymentStatus,
      customerNotes: dto.customerNotes,
      consentStatus: dto.consentStatus,
      ...this.consentFields(dto),
    });
  }

  async import(tenantId: string, customers: CreateCustomerDto[]) {
    const result = await this.tenantPrisma.customers(tenantId).createMany(
      customers.map((dto) => ({
        customerName: dto.customerName,
        mobileNumber: dto.mobileNumber,
        email: dto.email,
        preferredLanguage: dto.preferredLanguage,
        contractNumber: dto.contractNumber,
        contractAmount: dto.contractAmount,
        purchaseDescription: dto.purchaseDescription,
        pendingAmount: dto.pendingAmount,
        dueDate: dto.dueDate === null ? null : dto.dueDate ? new Date(dto.dueDate) : undefined,
        paymentStatus: dto.paymentStatus,
        customerNotes: dto.customerNotes,
        consentStatus: dto.consentStatus,
        ...this.consentFields(dto),
      })),
    );
    return { imported: result.count };
  }

  async update(tenantId: string, id: string, dto: CreateCustomerDto) {
    const customer = await this.tenantPrisma.customers(tenantId).update(id, {
      customerName: dto.customerName,
      mobileNumber: dto.mobileNumber,
      email: dto.email,
      preferredLanguage: dto.preferredLanguage,
      contractNumber: dto.contractNumber,
      contractAmount: dto.contractAmount,
      purchaseDescription: dto.purchaseDescription,
      pendingAmount: dto.pendingAmount,
      dueDate: dto.dueDate === null ? null : dto.dueDate ? new Date(dto.dueDate) : undefined,
      paymentStatus: dto.paymentStatus,
      customerNotes: dto.customerNotes,
      consentStatus: dto.consentStatus,
      ...this.consentFields(dto),
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async archive(tenantId: string, id: string): Promise<{ archived: boolean }> {
    const result = await this.tenantPrisma.customers(tenantId).archive(id);
    if (result.count !== 1) throw new NotFoundException('Customer not found');
    return { archived: true };
  }

  private consentFields(dto: CreateCustomerDto) {
    if (dto.consentStatus === undefined) return {};
    if (dto.consentStatus === 'CONSENTED') {
      if (!dto.consentSource?.trim()) {
        throw new BadRequestException('A consent source is required when marking a customer as consented');
      }
      return {
        consentRecordedAt: new Date(),
        consentSource: dto.consentSource.trim(),
        optedOutAt: null,
      };
    }
    return {
      consentRecordedAt: null,
      consentSource: null,
      optedOutAt: dto.consentStatus === 'OPTED_OUT' ? new Date() : null,
    };
  }
}
