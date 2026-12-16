import { plainToInstance } from 'class-transformer';
import { CreateCustomerDto } from '../src/customers/dto/create-customer.dto';
import { CustomersService } from '../src/customers/customers.service';
import { TenantAwarePrisma } from '../src/tenants/tenant-aware.service';

describe('customer updates', () => {
  it('preserves null numeric values for clearing optional amounts', () => {
    const dto = plainToInstance(CreateCustomerDto, {
      customerName: 'Customer',
      mobileNumber: '+919876543210',
      contractAmount: null,
      purchaseDescription: null,
      pendingAmount: null,
    });

    expect(dto.contractAmount).toBeNull();
    expect(dto.pendingAmount).toBeNull();
  });

  it('clears nullable customer fields when updating', async () => {
    const update = jest.fn().mockResolvedValue({ id: 'customer-1' });
    const tenantPrisma = {
      customers: jest.fn().mockReturnValue({ update }),
    };
    const service = new CustomersService(tenantPrisma as unknown as TenantAwarePrisma);

    await service.update('tenant-1', 'customer-1', {
      customerName: 'Customer',
      mobileNumber: '+919876543210',
      email: null,
      contractAmount: null,
      purchaseDescription: null,
      pendingAmount: null,
      dueDate: null,
      customerNotes: null,
      consentStatus: 'UNVERIFIED',
    });

    expect(update).toHaveBeenCalledWith(
      'customer-1',
      expect.objectContaining({
        email: null,
        contractAmount: null,
        pendingAmount: null,
        dueDate: null,
        customerNotes: null,
      }),
    );
  });
});
