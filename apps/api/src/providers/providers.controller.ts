import { BadRequestException, Body, Controller, Post, Query, UnauthorizedException } from '@nestjs/common';
import { CallStatus } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/public.decorator';

const providerStatuses: Record<string, CallStatus> = {
  queued: CallStatus.INITIATED,
  ringing: CallStatus.RINGING,
  'in-progress': CallStatus.IN_PROGRESS,
  completed: CallStatus.COMPLETED,
  failed: CallStatus.FAILED,
  busy: CallStatus.BUSY,
  'no-answer': CallStatus.NO_ANSWER,
  canceled: CallStatus.CANCELLED,
  cancelled: CallStatus.CANCELLED,
};

@Controller('providers/exotel')
export class ProvidersController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post('callback')
  async callback(
    @Query('callId') callId: string,
    @Query('signature') signature: string,
    @Body() body: Record<string, unknown>,
  ) {
    const secret = process.env.EXOTEL_CALLBACK_SECRET;
    if (!secret) throw new UnauthorizedException('Provider callbacks are not configured');

    const expected = createHmac('sha256', secret).update(callId ?? '').digest();
    let received: Buffer;
    try {
      received = Buffer.from(signature ?? '', 'hex');
    } catch {
      throw new UnauthorizedException('Invalid provider callback signature');
    }
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
      throw new UnauthorizedException('Invalid provider callback signature');
    }

    const providerCallId = this.readValue(body, 'CallSid', 'call_sid');
    const rawStatus = this.readValue(body, 'CallStatus', 'Status', 'status')?.toLowerCase();
    const status = rawStatus ? providerStatuses[rawStatus] : undefined;
    if (!callId || !providerCallId || !status) {
      throw new BadRequestException('Callback is missing a call ID or supported status');
    }

    const terminal = ['COMPLETED', 'FAILED', 'BUSY', 'NO_ANSWER', 'CANCELLED'].includes(status);
    const answered = ['IN_PROGRESS', 'COMPLETED'].includes(status);
    const durationValue = this.readValue(body, 'CallDuration', 'Duration', 'duration');
    const duration = durationValue ? Number(durationValue) : undefined;
    const call = await this.prisma.call.findFirst({
      where: { id: callId, providerCallId },
      select: { id: true, tenantId: true, campaignId: true },
    });
    if (!call) {
      throw new BadRequestException('No matching call found for provider callback');
    }

    await this.prisma.call.update({
      where: { id: call.id },
      data: {
        status,
        ...(terminal ? { endedAt: new Date() } : {}),
        ...(answered ? { startedAt: new Date() } : {}),
        ...(duration !== undefined && Number.isInteger(duration) && duration >= 0
          ? { durationSeconds: duration }
          : {}),
      },
    });

    if (terminal && call.campaignId) {
      const unfinishedCalls = await this.prisma.call.count({
        where: {
          campaignId: call.campaignId,
          tenantId: call.tenantId,
          status: { notIn: ['COMPLETED', 'FAILED', 'BUSY', 'NO_ANSWER', 'CANCELLED'] },
        },
      });
      if (unfinishedCalls === 0) {
        await this.prisma.campaign.updateMany({
          where: { id: call.campaignId, tenantId: call.tenantId, status: 'RUNNING' },
          data: { status: 'COMPLETED' },
        });
      }
    }
    return { received: true };
  }

  private readValue(body: Record<string, unknown>, ...keys: string[]): string | undefined {
    for (const key of keys) {
      const value = body[key];
      if (typeof value === 'string') return value;
      if (typeof value === 'number') return String(value);
    }
    return undefined;
  }
}
