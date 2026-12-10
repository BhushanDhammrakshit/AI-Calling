import { CallStatus, PrismaClient } from '@prisma/client';
import { Job, Worker } from 'bullmq';
import { createHmac } from 'crypto';
import IORedis from 'ioredis';

export interface CallJobData {
  callId: string;
  tenantId: string;
  customerId: string;
  customerName: string;
  mobileNumber: string;
  businessName: string;
  language: string;
  script: string;
}

export interface AgentCallContext extends CallJobData {}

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

function isWithinCallingWindow(): boolean {
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const weekday = parts.find((part) => part.type === 'weekday')?.value;
  return weekday !== 'Sun' && weekday !== 'Sat' && hour >= 9 && hour < 18;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function makeAgentStreamUrl(callId: string): string {
  const streamUrl = new URL(requiredEnv('AGENTSTREAM_PUBLIC_URL'));
  const signature = createHmac('sha256', requiredEnv('AGENTSTREAM_SECRET'))
    .update(callId)
    .digest('hex');
  streamUrl.searchParams.set('callId', callId);
  streamUrl.searchParams.set('signature', signature);
  return streamUrl.toString();
}

function makeStatusCallbackUrl(callId: string): string {
  const callbackUrl = new URL('/api/providers/exotel/callback', requiredEnv('API_PUBLIC_URL'));
  const signature = createHmac('sha256', requiredEnv('EXOTEL_CALLBACK_SECRET'))
    .update(callId)
    .digest('hex');
  callbackUrl.searchParams.set('callId', callId);
  callbackUrl.searchParams.set('signature', signature);
  return callbackUrl.toString();
}

function mapProviderStatus(status: string | undefined): CallStatus {
  return status ? providerStatuses[status.toLowerCase()] ?? CallStatus.INITIATED : CallStatus.INITIATED;
}

export function normalizeIndianNumber(value: string): string {
  const compact = value.replace(/[\s()-]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(compact)) return compact;
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  throw new Error('Recipient mobile number must be a valid Indian mobile number');
}

async function completeCampaignIfFinished(
  prisma: PrismaClient,
  campaignId: string | null,
  tenantId: string,
) {
  if (!campaignId) return;
  const unfinishedCalls = await prisma.call.count({
    where: {
      campaignId,
      tenantId,
      status: { notIn: [CallStatus.COMPLETED, CallStatus.FAILED, CallStatus.BUSY, CallStatus.NO_ANSWER, CallStatus.CANCELLED] },
    },
  });
  if (unfinishedCalls === 0) {
    await prisma.campaign.updateMany({
      where: { id: campaignId, tenantId, status: 'RUNNING' },
      data: { status: 'COMPLETED' },
    });
  }
}

async function placeCall(job: Job<CallJobData>, prisma: PrismaClient, redis: IORedis) {
  const data = job.data;
  const call = await prisma.call.findFirst({
    where: { id: data.callId, tenantId: data.tenantId },
    include: { customer: true, campaign: true },
  });
  if (!call) throw new Error('Call record is missing');
  if (call.status !== CallStatus.QUEUED) return;

  if (
    !isWithinCallingWindow() ||
    call.customer.consentStatus !== 'CONSENTED' ||
    !call.customer.consentRecordedAt ||
    call.customer.optedOutAt ||
    call.customer.archivedAt ||
    !call.campaign ||
    call.campaign.status !== 'RUNNING'
  ) {
    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.CANCELLED, endedAt: new Date(), outcome: 'Recipient or calling-window eligibility changed' },
    });
    await completeCampaignIfFinished(prisma, call.campaignId, data.tenantId);
    return;
  }

  const context: AgentCallContext = {
    ...data,
    customerName: call.customer.customerName,
    mobileNumber: call.customer.mobileNumber,
    language: call.campaign.language,
    script: call.campaign.script,
  };
  let providerCallId: string;
  let providerStatus: string | undefined;
  try {
    await redis.set(`agent-call:${call.id}`, JSON.stringify(context), 'EX', 14_400);
    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.INITIATED, initiatedAt: new Date() },
    });
    const host = requiredEnv('EXOTEL_HOST');
    if (!['api.in.exotel.com', 'api.exotel.com'].includes(host)) {
      throw new Error('EXOTEL_HOST must be api.in.exotel.com or api.exotel.com');
    }
    const accountSid = requiredEnv('EXOTEL_ACCOUNT_SID');
    const endpoint = `https://${host}/v1/Accounts/${encodeURIComponent(accountSid)}/Calls/connect.json`;
    const body = new URLSearchParams({
      From: normalizeIndianNumber(context.mobileNumber),
      CallerId: requiredEnv('EXOTEL_CALLER_ID'),
      StreamUrl: makeAgentStreamUrl(call.id),
      StreamType: 'bidirectional',
      Record: 'false',
      StatusCallback: makeStatusCallbackUrl(call.id),
      'StatusCallbackEvents[]': 'terminal',
    });
    const credentials = Buffer.from(
      `${requiredEnv('EXOTEL_API_KEY')}:${requiredEnv('EXOTEL_API_TOKEN')}`,
    ).toString('base64');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(`Exotel returned HTTP ${response.status}`);
    }

    let responseBody: { Call?: { Sid?: string; Status?: string } };
    try {
      responseBody = JSON.parse(responseText) as { Call?: { Sid?: string; Status?: string } };
    } catch {
      throw new Error('Exotel returned an invalid response');
    }
    providerCallId = responseBody.Call?.Sid ?? '';
    providerStatus = responseBody.Call?.Status;
    if (!providerCallId) throw new Error('Exotel response did not include a call ID');
  } catch (error) {
    await redis.del(`agent-call:${call.id}`);
    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.FAILED, endedAt: new Date(), outcome: 'Provider request failed' },
    });
    await completeCampaignIfFinished(prisma, call.campaignId, data.tenantId);
    throw error;
  }

  await prisma.call.update({
    where: { id: call.id },
    data: {
      providerCallId,
      status: mapProviderStatus(providerStatus),
      initiatedAt: new Date(),
    },
  });
  await prisma.customer.update({
    where: { id: call.customerId },
    data: { lastCallDate: new Date() },
  });
}

export function createCallWorker(connection: IORedis, prisma: PrismaClient): Worker<CallJobData> {
  return new Worker<CallJobData>(
    'campaign-processing',
    (job) => placeCall(job, prisma, connection),
    { connection, concurrency: 1 },
  );
}
