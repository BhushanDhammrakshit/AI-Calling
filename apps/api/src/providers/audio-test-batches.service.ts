import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CallStatus } from '../prisma-enums';
import { PrismaService } from '../prisma/prisma.service';
import { signAudioAssetId } from './audio-signature';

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

const activeStatuses = [
  CallStatus.INITIATED,
  CallStatus.RINGING,
  CallStatus.IN_PROGRESS,
];

const terminalStatuses: CallStatus[] = [
  CallStatus.COMPLETED,
  CallStatus.FAILED,
  CallStatus.BUSY,
  CallStatus.NO_ANSWER,
  CallStatus.CANCELLED,
];

function allowedPreviousStatuses(status: CallStatus): CallStatus[] {
  if (status === CallStatus.INITIATED) return [CallStatus.QUEUED];
  if (status === CallStatus.RINGING) return [CallStatus.QUEUED, CallStatus.INITIATED];
  if (status === CallStatus.IN_PROGRESS) {
    return [CallStatus.QUEUED, CallStatus.INITIATED, CallStatus.RINGING];
  }
  return terminalStatuses.includes(status)
    ? [CallStatus.QUEUED, CallStatus.INITIATED, CallStatus.RINGING, CallStatus.IN_PROGRESS]
    : [];
}

@Injectable()
export class AudioTestBatchesService {
  constructor(private readonly prisma: PrismaService) {}

  async createBatch(
    tenantId: string,
    userId: string,
    inputNumbers: string[],
    consentConfirmed: boolean,
    options: { apiKeyId?: string; audioAssetId?: string } = {},
  ) {
    if (!consentConfirmed) {
      throw new BadRequestException('Confirm that every recipient has explicitly consented to this call');
    }
    const numbers = inputNumbers.map((number) => number.trim());
    if (numbers.some((number) => !number)) {
      throw new BadRequestException('Remove empty entries from the phone number list');
    }
    const activeBatch = await this.prisma.audioTestBatch.findFirst({
      where: { tenantId, status: { in: ['QUEUED', 'RUNNING'] } },
      select: { id: true },
    });
    if (activeBatch) {
      throw new ConflictException('Finish the current audio test batch before starting another');
    }

    const batch = await this.prisma.audioTestBatch.create({
      data: {
        tenantId,
        createdByUserId: userId,
        apiKeyId: options.apiKeyId,
        audioAssetId: options.audioAssetId,
        totalCalls: numbers.length,
        calls: {
          create: numbers.map((phoneNumber, position) => ({
            tenantId,
            phoneNumber,
            position,
            events: {
              create: {
                eventType: 'QUEUED',
                detail: `Number ${position + 1} was added to the batch.`,
              },
            },
          })),
        },
      },
      select: { id: true },
    });

    return this.getBatch(tenantId, batch.id);
  }

  listBatches(tenantId: string) {
    return this.prisma.audioTestBatch.findMany({
      where: { tenantId },
      select: {
        id: true,
        status: true,
        totalCalls: true,
        createdAt: true,
        startedAt: true,
        completedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async getBatch(tenantId: string, batchId: string) {
    const batch = await this.prisma.audioTestBatch.findFirst({
      where: { id: batchId, tenantId },
      include: {
        calls: {
          orderBy: { position: 'asc' },
          include: { events: { orderBy: { createdAt: 'asc' } } },
        },
      },
    });
    if (!batch) throw new NotFoundException('Audio test batch not found');
    return batch;
  }

  async startNext(
    tenantId: string,
    batchId: string,
  ): Promise<Awaited<ReturnType<AudioTestBatchesService['getBatch']>>> {
    const batch = await this.prisma.audioTestBatch.findFirst({
      where: { id: batchId, tenantId },
      select: {
        id: true,
        status: true,
        startedAt: true,
        totalCalls: true,
        audioAssetId: true,
        apiKeyId: true,
      },
    });
    if (!batch) throw new NotFoundException('Audio test batch not found');
    if (batch.status === 'COMPLETED') return this.getBatch(tenantId, batchId);

    const activeCall = await this.prisma.audioTestCall.findFirst({
      where: { batchId, tenantId, status: { in: activeStatuses } },
      select: { id: true },
    });
    if (activeCall) return this.getBatch(tenantId, batchId);

    const nextCall = await this.prisma.audioTestCall.findFirst({
      where: { batchId, tenantId, status: CallStatus.QUEUED },
      orderBy: { position: 'asc' },
      select: { id: true, phoneNumber: true, position: true },
    });
    if (!nextCall) {
      await this.prisma.audioTestBatch.updateMany({
        where: { id: batchId, tenantId, status: { not: 'COMPLETED' } },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      return this.getBatch(tenantId, batchId);
    }

    const initiatedAt = new Date();
    const claimed = await this.prisma.audioTestCall.updateMany({
      where: { id: nextCall.id, tenantId, status: CallStatus.QUEUED },
      data: {
        status: CallStatus.INITIATED,
        statusDetail: 'Submitting call request to Plivo.',
        initiatedAt,
      },
    });
    if (claimed.count === 0) return this.getBatch(tenantId, batchId);

    await this.prisma.audioTestBatch.updateMany({
      where: { id: batchId, tenantId, status: 'QUEUED' },
      data: { status: 'RUNNING', startedAt: batch.startedAt ?? initiatedAt },
    });
    await this.prisma.audioTestCallEvent.create({
      data: {
        audioTestCallId: nextCall.id,
        eventType: 'INITIATED',
        detail: `Starting number ${nextCall.position + 1} of ${batch.totalCalls}.`,
      },
    });

    const submitted = await this.submitCall(nextCall.id, nextCall.phoneNumber, batch.audioAssetId);
    if (!submitted && batch.apiKeyId) return this.startNext(tenantId, batchId);
    return this.getBatch(tenantId, batchId);
  }

  async recordProviderStatus(testCallId: string, body: Record<string, unknown>) {
    const rawStatus = this.readValue(body, 'CallStatus', 'status')?.toLowerCase();
    const status = rawStatus ? providerStatuses[rawStatus] : undefined;
    const providerCallId = this.readValue(body, 'CallUUID', 'call_uuid');
    if (!status || !providerCallId) {
      throw new BadRequestException('Callback is missing a provider call ID or supported status');
    }

    const call = await this.prisma.audioTestCall.findUnique({
      where: { id: testCallId },
      select: { id: true, tenantId: true, batchId: true },
    });
    if (!call) throw new NotFoundException('Audio test call not found');

    const durationValue = this.readValue(body, 'Duration', 'duration', 'BillDuration');
    const duration = durationValue ? Number(durationValue) : undefined;
    const providerDetail = this.readValue(body, 'HangupCauseName', 'HangupCause', 'Error');
    const statusDetail = `Plivo reported ${rawStatus}${providerDetail ? `: ${providerDetail}` : '.'}`;
    const terminal = terminalStatuses.includes(status);
    const now = new Date();
    const updated = await this.prisma.audioTestCall.updateMany({
      where: {
        id: call.id,
        status: { in: allowedPreviousStatuses(status) },
      },
      data: {
        providerCallId,
        status,
        statusDetail,
        ...(status === CallStatus.IN_PROGRESS ? { answeredAt: now } : {}),
        ...(terminal ? { endedAt: now } : {}),
        ...(duration !== undefined && Number.isInteger(duration) && duration >= 0
          ? { durationSeconds: duration }
          : {}),
      },
    });
    if (updated.count === 0) return { received: true };

    await this.prisma.audioTestCallEvent.create({
      data: {
        audioTestCallId: call.id,
        eventType: status,
        detail: statusDetail,
      },
    });

    if (terminal) {
      const remainingCalls = await this.prisma.audioTestCall.count({
        where: {
          batchId: call.batchId,
          status: { in: [CallStatus.QUEUED, ...activeStatuses] },
        },
      });
      if (remainingCalls === 0) {
        await this.prisma.audioTestBatch.updateMany({
          where: { id: call.batchId, status: { not: 'COMPLETED' } },
          data: { status: 'COMPLETED', completedAt: now },
        });
      }
      const batch = await this.prisma.audioTestBatch.findUnique({
        where: { id: call.batchId },
        select: { apiKeyId: true },
      });
      if (batch?.apiKeyId && remainingCalls > 0) {
        await this.startNext(call.tenantId, call.batchId);
      }
    }

    return { received: true };
  }

  private async submitCall(
    testCallId: string,
    phoneNumber: string,
    audioAssetId: string | null,
  ): Promise<boolean> {
    let requestId: string | undefined;
    try {
      const authId = process.env.PLIVO_AUTH_ID;
      const authToken = process.env.PLIVO_AUTH_TOKEN;
      const from = process.env.PLIVO_CALLER_ID;
      const apiPublicUrl = (process.env.API_PUBLIC_URL ?? '').replace(/\/$/, '');
      if (!authId || !authToken || !from || !apiPublicUrl) {
        throw new Error('Plivo credentials or API_PUBLIC_URL are not configured');
      }

      const statusUrl = new URL('/api/providers/plivo/test-call-batches/status', apiPublicUrl);
      statusUrl.searchParams.set('testCallId', testCallId);
      const answerUrl = new URL('/api/providers/plivo/test-answer', apiPublicUrl);
      if (audioAssetId) {
        const expiresAt = String(Date.now() + 30 * 60 * 1000);
        answerUrl.searchParams.set('audioAssetId', audioAssetId);
        answerUrl.searchParams.set('expiresAt', expiresAt);
        answerUrl.searchParams.set('signature', signAudioAssetId(audioAssetId, expiresAt));
      }
      const response = await fetch(`https://api.plivo.com/v1/Account/${encodeURIComponent(authId)}/Call/`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${authId}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          from,
          to: phoneNumber,
          answer_url: answerUrl.toString(),
          answer_method: 'POST',
          ring_url: statusUrl.toString(),
          ring_method: 'POST',
          hangup_url: statusUrl.toString(),
          hangup_method: 'POST',
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const responseText = await response.text();
      let result: Record<string, unknown> = {};
      if (responseText) {
        try {
          const parsed = JSON.parse(responseText) as unknown;
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            result = parsed as Record<string, unknown>;
          }
        } catch {
          if (response.ok) throw new Error('Plivo returned an unreadable response');
        }
      }
      if (!response.ok) {
        const providerError = typeof result.error === 'string' ? result.error : `HTTP ${response.status}`;
        throw new Error(`Plivo rejected the call: ${providerError}`);
      }

      requestId = this.readValue(result, 'request_uuid', 'requestUUID');
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unable to submit the call to Plivo';
      const endedAt = new Date();
      await this.prisma.audioTestCall.updateMany({
        where: { id: testCallId, status: CallStatus.INITIATED },
        data: { status: CallStatus.FAILED, statusDetail: detail, endedAt },
      });
      await this.prisma.audioTestCallEvent.create({
        data: {
          audioTestCallId: testCallId,
          eventType: 'FAILED',
          detail,
        },
      });
      return false;
    }

    await this.prisma.audioTestCall.update({
      where: { id: testCallId },
      data: {
        providerRequestId: requestId,
        statusDetail: 'Plivo accepted the request; waiting for the call status.',
      },
    });
    await this.prisma.audioTestCallEvent.create({
      data: {
        audioTestCallId: testCallId,
        eventType: 'PROVIDER_ACCEPTED',
        detail: requestId
          ? `Plivo accepted the call request (${requestId}).`
          : 'Plivo accepted the call request.',
      },
    });
    return true;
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
