import { Controller, Get, NotFoundException, Param, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Calls')
@ApiBearerAuth()
@Controller('calls')
export class CallsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  findAll(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string) {
    const parsedLimit = Number(limit ?? 50);
    const take = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 50;
    return this.prisma.call.findMany({
      where: {
        tenantId: req.user.tenantId,
        providerCallId: { not: null },
      },
      include: {
        customer: { select: { id: true, customerName: true, mobileNumber: true } },
        campaign: { select: { id: true, name: true } },
        followUps: { where: { status: 'PENDING' }, orderBy: { dueAt: 'asc' }, take: 1 },
        commitments: { where: { status: 'PENDING' }, orderBy: { promisedAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  @Get(':callId/ai-turns')
  async findAiTurns(@Req() req: AuthenticatedRequest, @Param('callId') callId: string) {
    const call = await this.prisma.call.findFirst({
      where: { id: callId, tenantId: req.user.tenantId },
      select: { id: true },
    });
    if (!call) throw new NotFoundException('Call not found');

    return this.prisma.callAiTurn.findMany({
      where: { callId, tenantId: req.user.tenantId },
      orderBy: { turnNumber: 'asc' },
    });
  }
}
