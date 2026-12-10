import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { CampaignsService } from './campaigns.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Campaigns')
@ApiBearerAuth()
@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    return this.campaigns.findAll(req.user.tenantId);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateCampaignDto) {
    return this.campaigns.create(req.user.tenantId, dto);
  }

  @Post(':id/start')
  start(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.campaigns.start(req.user.tenantId, id);
  }
}
