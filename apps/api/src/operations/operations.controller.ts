import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import {
  CreateCommitmentDto,
  CreateFollowUpDto,
  UpdateCommitmentDto,
  UpdateFollowUpDto,
} from './dto/operation.dto';
import { OperationsService } from './operations.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Follow-ups and payment commitments')
@ApiBearerAuth()
@Controller()
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('follow-ups')
  findFollowUps(@Req() req: AuthenticatedRequest) {
    return this.operations.findFollowUps(req.user.tenantId);
  }

  @Post('follow-ups')
  createFollowUp(@Req() req: AuthenticatedRequest, @Body() dto: CreateFollowUpDto) {
    return this.operations.createFollowUp(req.user.tenantId, dto);
  }

  @Patch('follow-ups/:id')
  updateFollowUp(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateFollowUpDto,
  ) {
    return this.operations.updateFollowUp(req.user.tenantId, id, dto);
  }

  @Get('payment-commitments')
  findCommitments(@Req() req: AuthenticatedRequest) {
    return this.operations.findCommitments(req.user.tenantId);
  }

  @Post('payment-commitments')
  createCommitment(@Req() req: AuthenticatedRequest, @Body() dto: CreateCommitmentDto) {
    return this.operations.createCommitment(req.user.tenantId, dto);
  }

  @Patch('payment-commitments/:id')
  updateCommitment(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateCommitmentDto,
  ) {
    return this.operations.updateCommitment(req.user.tenantId, id, dto);
  }
}
