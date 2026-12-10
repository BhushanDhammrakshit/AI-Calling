import { Body, Controller, ForbiddenException, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { CreateInvitationDto } from './dto/create-invitation.dto';
import { TeamService } from './team.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Team')
@ApiBearerAuth()
@Controller('team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  findMembers(@Req() req: AuthenticatedRequest) {
    if (!['Business Owner', 'Business Manager'].includes(req.user.role)) {
      throw new ForbiddenException('Your role cannot view team members');
    }
    return this.team.findMembers(req.user.tenantId);
  }

  @Post('invitations')
  createInvitation(@Req() req: AuthenticatedRequest, @Body() dto: CreateInvitationDto) {
    if (req.user.role !== 'Business Owner') {
      throw new ForbiddenException('Only a Business Owner can invite team members');
    }
    return this.team.createInvitation(req.user.tenantId, dto);
  }
}
