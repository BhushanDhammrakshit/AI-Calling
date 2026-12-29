import { Controller, ForbiddenException, Get, Req } from '@nestjs/common';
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
    if (req.user.role !== 'Super Admin' || !req.user.permissions.includes('admin:*')) {
      throw new ForbiddenException('Only a Super Admin can view platform usage');
    }
    return this.admin.overview();
  }
}
