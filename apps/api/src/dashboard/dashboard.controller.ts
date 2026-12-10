import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { DashboardService } from './dashboard.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    return this.dashboard.summary(req.user.tenantId);
  }

  @Get('call-analytics')
  callAnalytics(@Req() req: AuthenticatedRequest) {
    return this.dashboard.callAnalytics(req.user.tenantId);
  }

  @Get('payment-analytics')
  paymentAnalytics(@Req() req: AuthenticatedRequest) {
    return this.dashboard.paymentAnalytics(req.user.tenantId);
  }
}
