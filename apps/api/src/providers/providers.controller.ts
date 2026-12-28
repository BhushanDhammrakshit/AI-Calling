import { BadRequestException, Body, Controller, Get, Header, InternalServerErrorException, Param, Post, Query, Req, StreamableFile, UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { createReadStream, existsSync } from 'fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'path';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/public.decorator';
import { CallStatus } from '../prisma-enums';
import { verifyPlivoWebhook } from './plivo-signature';
import { ApiPlatformService } from './api-platform.service';
import { verifyAudioAssetSignature } from './audio-signature';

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

const terminalStatuses: CallStatus[] = [
  CallStatus.COMPLETED,
  CallStatus.FAILED,
  CallStatus.BUSY,
  CallStatus.NO_ANSWER,
  CallStatus.CANCELLED,
];

function allowedStatusTransitions(status: CallStatus): CallStatus[] {
  if (status === CallStatus.INITIATED) return [CallStatus.QUEUED];
  if (status === CallStatus.RINGING) return [CallStatus.QUEUED, CallStatus.INITIATED];
  if (status === CallStatus.IN_PROGRESS) {
    return [CallStatus.QUEUED, CallStatus.INITIATED, CallStatus.RINGING];
  }
  return terminalStatuses.includes(status)
    ? [CallStatus.QUEUED, CallStatus.INITIATED, CallStatus.RINGING, CallStatus.IN_PROGRESS]
    : [];
}

@Controller('providers/plivo')
export class ProvidersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly api: ApiPlatformService,
  ) {}

  @Public()
  @Get('test-audio.mp3')
  @Header('Content-Type', 'audio/mpeg')
  @Header('Cache-Control', 'public, max-age=3600')
  testAudio(): StreamableFile {
    const audioFile = 'AUDIO-2026-12-28-14-17-37_9304.mp3';
    const audioPath = [
      resolve(process.cwd(), 'public', audioFile),
      resolve(process.cwd(), 'apps', 'api', 'public', audioFile),
      resolve(__dirname, '../../public', audioFile),
      resolve(__dirname, '../public', audioFile),
    ].find(existsSync);
    if (!audioPath) {
      throw new InternalServerErrorException('Test audio file is missing from the API deployment');
    }
    return new StreamableFile(createReadStream(audioPath));
  }

  @Public()
  @Get('audio/:assetId')
  async uploadedAudio(
    @Param('assetId') assetId: string,
    @Query('expiresAt') expiresAt: string,
    @Query('signature') signature: string,
  ): Promise<StreamableFile> {
    if (!expiresAt || !signature) throw new UnauthorizedException('Audio access signature is required');
    const audio = await this.api.getPublicAudio(assetId, expiresAt, signature);
    return new StreamableFile(audio.buffer, { type: audio.mimeType });
  }

  @Public()
  @Post('test-answer')
  @Header('Content-Type', 'text/xml')
  testAnswer(
    @Req() request: Request,
    @Body() body: Record<string, unknown>,
    @Query('audioAssetId') audioAssetId?: string,
    @Query('expiresAt') expiresAt?: string,
    @Query('signature') signature?: string,
  ): string {
    this.verifyWebhook(request, body);
    const apiPublicUrl = (process.env.API_PUBLIC_URL ?? '').replace(/\/$/, '');
    if (!apiPublicUrl) throw new BadRequestException('API_PUBLIC_URL is not configured');
    const hasUploadedAudio = Boolean(audioAssetId || expiresAt || signature);
    if (hasUploadedAudio && (!audioAssetId || !expiresAt || !signature)) {
      throw new BadRequestException('Uploaded audio URL is incomplete');
    }
    if (audioAssetId && expiresAt && signature
      && !verifyAudioAssetSignature(audioAssetId, expiresAt, signature)) {
      throw new UnauthorizedException('Invalid uploaded audio signature');
    }
    const audioUrl = audioAssetId && expiresAt && signature
      ? `${apiPublicUrl}/api/providers/plivo/audio/${encodeURIComponent(audioAssetId)}?expiresAt=${encodeURIComponent(expiresAt)}&signature=${encodeURIComponent(signature)}`
      : `${apiPublicUrl}/api/providers/plivo/test-audio.mp3`;
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      `  <Play>${this.escapeXml(audioUrl)}</Play>`,
      '</Response>',
    ].join('');
  }

  @Public()
  @Post('answer')
  @Header('Content-Type', 'text/xml')
  answer(
    @Req() request: Request,
    @Query('callId') callId: string,
    @Body() body: Record<string, unknown>,
    @Query('sttLanguageCode') sttLanguageCode?: string,
  ): string {
    const startedAt = performance.now();
    if (!callId) throw new BadRequestException('Answer webhook is missing a call ID');
    this.verifyWebhook(request, body);
    console.info(JSON.stringify({
      event: 'plivo_answer_webhook_received',
      callId,
      timestamp: new Date().toISOString(),
    }));
    const streamUrl = new URL(process.env.AGENTSTREAM_PUBLIC_URL ?? '');
    const streamSignature = createHmac('sha256', process.env.AGENTSTREAM_SECRET ?? '')
      .update(callId)
      .digest('hex');
    streamUrl.searchParams.set('callId', callId);
    streamUrl.searchParams.set('signature', streamSignature);
    if (sttLanguageCode !== undefined) {
      const sttSignature = createHmac('sha256', process.env.AGENTSTREAM_SECRET ?? '')
        .update(callId)
        .update('\0')
        .update(sttLanguageCode)
        .digest('hex');
      streamUrl.searchParams.set('sttLanguageCode', sttLanguageCode);
      streamUrl.searchParams.set('sttSignature', sttSignature);
    }

    const response = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      '  <Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">',
      `    ${this.escapeXml(streamUrl.toString())}`,
      '  </Stream>',
      '</Response>',
    ].join('');
    console.info(JSON.stringify({
      event: 'plivo_answer_webhook_responded',
      callId,
      timestamp: new Date().toISOString(),
      durationMs: Math.round(performance.now() - startedAt),
    }));
    return response;
  }

  @Public()
  @Post('callback')
  async callback(
    @Req() request: Request,
    @Query('callId') callId: string,
    @Body() body: Record<string, unknown>,
  ) {
    this.verifyWebhook(request, body);

    const providerCallId = this.readValue(body, 'CallUUID', 'call_uuid');
    const rawStatus = this.readValue(body, 'CallStatus', 'status')?.toLowerCase();
    const status = rawStatus ? providerStatuses[rawStatus] : undefined;
    if (!callId || !providerCallId || !status) {
      throw new BadRequestException('Callback is missing a call ID or supported status');
    }

    const terminal = terminalStatuses.includes(status);
    const answered = ['IN_PROGRESS', 'COMPLETED'].includes(status);
    const durationValue = this.readValue(body, 'Duration', 'duration', 'BillDuration');
    const duration = durationValue ? Number(durationValue) : undefined;
    const call = await this.prisma.call.findFirst({
      where: { id: callId },
      select: { id: true, tenantId: true, campaignId: true },
    });
    if (!call) {
      throw new BadRequestException('No matching call found for provider callback');
    }

    const updated = await this.prisma.call.updateMany({
      where: {
        id: call.id,
        tenantId: call.tenantId,
        status: { in: allowedStatusTransitions(status) },
      },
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

    if (updated.count > 0 && terminal && call.campaignId) {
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

  private verifyWebhook(request: Request, body: Record<string, unknown>): void {
    const authToken = process.env.PLIVO_AUTH_TOKEN;
    if (!authToken || !verifyPlivoWebhook(request, 'POST', body, authToken)) {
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
