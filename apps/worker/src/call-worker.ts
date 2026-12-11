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
  pendingAmount: string | null;
  dueDate: string | null;
  customerNotes: string | null;
  paymentStatus: string;
  preferredLanguage: string | null;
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

function makeProviderCallbackUrl(path: string, callId: string): string {
  const callbackUrl = new URL(path, requiredEnv('API_PUBLIC_URL'));
  const signature = createHmac('sha256', requiredEnv('PLIVO_CALLBACK_SECRET'))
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
    pendingAmount: call.customer.pendingAmount?.toString() ?? null,
    dueDate: call.customer.dueDate?.toISOString() ?? null,
    customerNotes: call.customer.customerNotes,
    paymentStatus: call.customer.paymentStatus,
    preferredLanguage: call.customer.preferredLanguage,
  };
  let providerCallId: string;
  let providerStatus: string | undefined;
  try {
    await redis.set(`agent-call:${call.id}`, JSON.stringify(context), 'EX', 14_400);
    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.INITIATED, initiatedAt: new Date() },
    });
    const authId = requiredEnv('PLIVO_AUTH_ID');
    const endpoint = `https://api.plivo.com/v1/Account/${encodeURIComponent(authId)}/Call/`;
    const body = new URLSearchParams({
      from: requiredEnv('PLIVO_CALLER_ID'),
      to: normalizeIndianNumber(context.mobileNumber),
      answer_url: makeProviderCallbackUrl('/api/providers/plivo/answer', call.id),
      answer_method: 'POST',
      ring_url: makeProviderCallbackUrl('/api/providers/plivo/callback', call.id),
      ring_method: 'POST',
      hangup_url: makeProviderCallbackUrl('/api/providers/plivo/callback', call.id),
      hangup_method: 'POST',
      machine_detection: 'true',
    });
    const credentials = Buffer.from(
      `${authId}:${requiredEnv('PLIVO_AUTH_TOKEN')}`,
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
      throw new Error(`Plivo returned HTTP ${response.status}`);
    }

    let responseBody: { request_uuid?: string };
    try {
      responseBody = JSON.parse(responseText) as { request_uuid?: string };
    } catch {
      throw new Error('Plivo returned an invalid response');
    }
    providerCallId = responseBody.request_uuid ?? '';
    providerStatus = 'queued';
    if (!providerCallId) throw new Error('Plivo response did not include a request UUID');
  } catch (error) {
    await redis.del(`agent-call:${call.id}`);
    await prisma.call.update({
      where: { id: call.id },
      data: {
        status: CallStatus.FAILED,
        endedAt: new Date(),
        outcome: 'provider failed',
        outcomeType: 'PROVIDER_FAILED',
        outcomeAt: new Date(),
        outcomeProcessedAt: new Date(),
        summary: 'The provider could not initiate the call.',
      },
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
