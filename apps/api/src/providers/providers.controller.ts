import { BadRequestException, Body, Controller, Header, Post, Query, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/public.decorator';
import { CallStatus } from '../prisma-enums';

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

@Controller('providers/plivo')
export class ProvidersController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post('answer')
  @Header('Content-Type', 'application/xml')
  answer(
    @Query('callId') callId: string,
    @Query('signature') signature: string,
  ): string {
    this.verifyCallback(callId, signature);
    const streamUrl = new URL(process.env.AGENTSTREAM_PUBLIC_URL ?? '');
    const streamSignature = createHmac('sha256', process.env.AGENTSTREAM_SECRET ?? '')
      .update(callId)
      .digest('hex');
    streamUrl.searchParams.set('callId', callId);
    streamUrl.searchParams.set('signature', streamSignature);

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      '  <Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">',
      `    ${this.escapeXml(streamUrl.toString())}`,
      '  </Stream>',
      '</Response>',
    ].join('');
  }

  @Public()
  @Post('callback')
  async callback(
    @Query('callId') callId: string,
    @Query('signature') signature: string,
    @Body() body: Record<string, unknown>,
  ) {
    this.verifyCallback(callId, signature);

    const providerCallId = this.readValue(body, 'CallUUID', 'call_uuid');
    const rawStatus = this.readValue(body, 'CallStatus', 'status')?.toLowerCase();
    const status = rawStatus ? providerStatuses[rawStatus] : undefined;
    if (!callId || !providerCallId || !status) {
      throw new BadRequestException('Callback is missing a call ID or supported status');
    }

    const terminal = ['COMPLETED', 'FAILED', 'BUSY', 'NO_ANSWER', 'CANCELLED'].includes(status);
    const answered = ['IN_PROGRESS', 'COMPLETED'].includes(status);
    const durationValue = this.readValue(body, 'BillDuration', 'Duration', 'duration');
    const duration = durationValue ? Number(durationValue) : undefined;
    const call = await this.prisma.call.findFirst({
      where: { id: callId },
      select: { id: true, tenantId: true, campaignId: true },
    });
    if (!call) {
      throw new BadRequestException('No matching call found for provider callback');
    }

    await this.prisma.call.update({
      where: { id: call.id },
      data: {
        providerCallId,
        status,
        ...(terminal ? { endedAt: new Date() } : {}),
        ...(answered ? { startedAt: new Date() } : {}),
        ...(duration !== undefined && Number.isInteger(duration) && duration >= 0
          ? { durationSeconds: duration }
          : {}),
        ...(terminal && status !== CallStatus.COMPLETED
          ? {
              outcomeAt: new Date(),
              outcomeProcessedAt: new Date(),
              outcomeType: status === CallStatus.FAILED
                ? 'PROVIDER_FAILED'
                : status === CallStatus.BUSY || status === CallStatus.NO_ANSWER
                  ? 'NO_RESPONSE'
                  : 'OTHER',
              outcome: status === CallStatus.FAILED
                ? 'provider failed'
                : status === CallStatus.BUSY || status === CallStatus.NO_ANSWER
                  ? 'no response'
                  : 'other',
              summary: `The provider ended the call with status ${status.toLowerCase().replaceAll('_', ' ')}.`,
            }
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

  private verifyCallback(callId: string, signature: string): void {
    const secret = process.env.PLIVO_CALLBACK_SECRET;
    if (!secret) throw new UnauthorizedException('Provider callbacks are not configured');
    const expected = createHmac('sha256', secret).update(callId ?? '').digest();
    const received = Buffer.from(signature ?? '', 'hex');
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
      throw new UnauthorizedException('Invalid provider callback signature');
    }
  }

  private escapeXml(value: string): string {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');
  }
}
