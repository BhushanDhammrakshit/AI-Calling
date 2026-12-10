import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { ImportCustomersDto } from './dto/import-customers.dto';
import { ListCustomersDto } from './dto/list-customers.dto';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  findAll(@Req() req: AuthenticatedRequest, @Query() dto: ListCustomersDto) {
    return this.customers.findAll(req.user.tenantId, dto);
  }

  @Get(':id')
  findOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.customers.findOne(req.user.tenantId, id);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateCustomerDto) {
    return this.customers.create(req.user.tenantId, dto);
  }

  @Post('import')
  import(@Req() req: AuthenticatedRequest, @Body() dto: ImportCustomersDto) {
    return this.customers.import(req.user.tenantId, dto.customers);
  }

  @Put(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: CreateCustomerDto,
  ) {
    return this.customers.update(req.user.tenantId, id, dto);
  }

  @Delete(':id')
  archive(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.customers.archive(req.user.tenantId, id);
  }
}
