import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ProfileService } from './profile.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Business Profile')
@ApiBearerAuth()
@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  find(@Req() req: AuthenticatedRequest) {
    return this.profile.find(req.user.tenantId, req.user.sub);
  }

  @Put()
  update(@Req() req: AuthenticatedRequest, @Body() dto: UpdateProfileDto) {
    return this.profile.update(req.user.tenantId, req.user.sub, dto);
  }
}
