import { Controller, ForbiddenException, Get, Param, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { AdminService } from './admin.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview(@Req() req: AuthenticatedRequest) {
    this.assertSuperAdmin(req);
    return this.admin.overview();
  }

  @Get('tenants/:tenantId/calls')
  tenantCalls(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
    @Query('type') type = 'test',
    @Query('page') page = '1',
  ) {
    this.assertSuperAdmin(req);
    return this.admin.tenantCalls(tenantId, type, Number(page));
  }

  private assertSuperAdmin(req: AuthenticatedRequest) {
    if (req.user.role !== 'Super Admin' || !req.user.permissions.includes('admin:*')) {
      throw new ForbiddenException('Only a Super Admin can view platform usage');
    }
  }
}
