import { Module } from '@nestjs/common';
import { TenantAwarePrisma } from '../tenants/tenant-aware.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService, TenantAwarePrisma],
})
export class CustomersModule {}
