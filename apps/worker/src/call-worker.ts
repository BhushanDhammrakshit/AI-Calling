import { CallStatus, PrismaClient } from '@prisma/client';
import { Job, Worker } from 'bullmq';
import { createHmac } from 'crypto';
import { performance } from 'node:perf_hooks';
import IORedis from 'ioredis';
import {
  discardPrewarmedCallStt,
  prepareSpeech,
  prewarmCallStt,
  SarvamTtsSession,
} from './agent-stream';
import {
  buildCallOpeningSegments,
  buildCallOpeningText,
  buildPaymentCallDateContext,
} from './voice-dialogue';

export interface CallJobData {
  callId: string;
  tenantId: string;
  customerId: string;
  customerName: string;
  mobileNumber: string;
  businessName: string;
  language: string;
  script: string;
  contractNumber: string | null;
  purchaseDescription: string | null;
  pendingAmount: string | null;
  dueDate: string | null;
  customerNotes: string | null;
  paymentStatus: string;
  preferredLanguage: string | null;
  previousOutcome?: {
    type: string;
    outcome: string | null;
    summary: string | null;
  } | null;
  previousPaymentCommitment?: {
    amount: string;
    promisedAt: string;
    status: string;
  } | null;
  followUp?: {
    reason: string | null;
    dueAt: string;
    status: string;
  } | null;
  customerRequestedCallback?: boolean;
  paymentClaimedPaid?: boolean;
}

export interface AgentCallContext extends CallJobData {
  tenantSttLanguageCode?: string;
  preparedGreeting?: {
    identityText: string;
    identityAudioBase64: string;
    followUpText: string;
    followUpAudioBase64: string;
  };
}

export function buildGreetingText(
  context: Pick<CallJobData, 'customerName' | 'businessName' | 'language' | 'pendingAmount'>
    & { daysOverdue?: number | null },
): string {
  return buildCallOpeningText(context);
}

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

function makeProviderCallbackUrl(
  path: string,
  callId: string,
  queryParameters: Record<string, string> = {},
): string {
  const callbackUrl = new URL(path, requiredEnv('API_PUBLIC_URL'));
  callbackUrl.searchParams.set('callId', callId);
  for (const [key, value] of Object.entries(queryParameters)) {
    callbackUrl.searchParams.set(key, value);
  }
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

async function placeCall(
  job: Job<CallJobData>,
  prisma: PrismaClient,
  redis: IORedis,
  agentStreamInSameProcess = false,
) {
  const data = job.data;
  const callStartedAt = performance.now();
  const logCallTiming = (event: string, details: Record<string, unknown> = {}) => {
    console.info(JSON.stringify({
      event,
      callId: data.callId,
      timestamp: new Date().toISOString(),
      elapsedMs: Math.round(performance.now() - callStartedAt),
      ...details,
    }));
  };
  logCallTiming('call_worker_job_started');
  const call = await prisma.call.findFirst({
    where: { id: data.callId, tenantId: data.tenantId },
    include: { customer: true, campaign: true, tenant: true },
  });
  if (!call) throw new Error('Call record is missing');
  if (call.status !== CallStatus.QUEUED) return;

  if (
    call.customer.consentStatus !== 'CONSENTED' ||
    !call.customer.consentRecordedAt ||
    call.customer.optedOutAt ||
    call.customer.archivedAt ||
    !call.campaign ||
    call.campaign.status !== 'RUNNING'
  ) {
    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.CANCELLED, endedAt: new Date(), outcome: 'Recipient eligibility changed' },
    });
    await completeCampaignIfFinished(prisma, call.campaignId, data.tenantId);
    return;
  }

  const [previousCall, previousPaymentCommitment, pendingFollowUp] = await Promise.all([
    prisma.call.findFirst({
      where: {
        tenantId: data.tenantId,
        customerId: call.customerId,
        id: { not: call.id },
        outcomeType: { not: null },
      },
      orderBy: [{ outcomeAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        outcomeType: true,
        outcome: true,
        summary: true,
        paymentClaimedPaid: true,
      },
    }),
    prisma.paymentCommitment.findFirst({
      where: {
        tenantId: data.tenantId,
        customerId: call.customerId,
      },
      orderBy: [{ promisedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        amount: true,
        promisedAt: true,
        status: true,
      },
    }),
    prisma.followUp.findFirst({
      where: {
        tenantId: data.tenantId,
        customerId: call.customerId,
        status: 'PENDING',
      },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
      select: {
        dueAt: true,
        note: true,
        status: true,
        call: {
          select: { followUpReason: true },
        },
      },
    }),
  ]);

  const context: AgentCallContext = {
    ...data,
    tenantSttLanguageCode: call.tenant.sttLanguageCode,
    customerName: call.customer.customerName,
    mobileNumber: call.customer.mobileNumber,
    language: call.campaign.language,
    script: call.campaign.script,
    contractNumber: call.customer.contractNumber,
    purchaseDescription: call.customer.purchaseDescription,
    pendingAmount: call.customer.pendingAmount?.toString() ?? null,
    dueDate: call.customer.dueDate?.toISOString() ?? null,
    customerNotes: call.customer.customerNotes,
    paymentStatus: call.customer.paymentStatus,
    preferredLanguage: call.customer.preferredLanguage,
    previousOutcome: previousCall?.outcomeType
      ? {
          type: previousCall.outcomeType,
          outcome: previousCall.outcome,
          summary: previousCall.summary,
        }
      : null,
    previousPaymentCommitment: previousPaymentCommitment
      ? {
          amount: previousPaymentCommitment.amount.toString(),
          promisedAt: previousPaymentCommitment.promisedAt.toISOString(),
          status: previousPaymentCommitment.status,
        }
      : null,
    followUp: pendingFollowUp
      ? {
          reason: pendingFollowUp.call?.followUpReason ?? pendingFollowUp.note,
          dueAt: pendingFollowUp.dueAt.toISOString(),
          status: pendingFollowUp.status,
        }
      : null,
    customerRequestedCallback: previousCall?.outcomeType === 'CALLBACK_REQUESTED',
    paymentClaimedPaid: previousCall?.paymentClaimedPaid ?? false,
  };
  if (agentStreamInSameProcess) {
    prewarmCallStt(call.id, context);
  } else {
    logCallTiming('sarvam_stt_preconnect_skipped', {
      reason: 'agent_stream_not_shared_in_process',
    });
  }
  const greetingPrebuildStartedAt = performance.now();
  logCallTiming('call_greeting_prebuild_started');
  try {
    const timeZone = context.language === 'Marathi'
      ? 'Asia/Kolkata'
      : process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata';
    const configuredExtensionLimit = Number(process.env.PAYMENT_EXTENSION_LIMIT_DAYS ?? 30);
    const extensionLimitDays = Number.isFinite(configuredExtensionLimit) && configuredExtensionLimit >= 0
      ? configuredExtensionLimit
      : 30;
    const dateContext = buildPaymentCallDateContext(
      context.dueDate,
      new Date(),
      timeZone,
      extensionLimitDays,
    );
    const greetingSegments = buildCallOpeningSegments({
      ...context,
      daysOverdue: dateContext.daysOverdue,
    });
    const ttsSession = new SarvamTtsSession(context.language);
    let identityAudio: Buffer;
    let followUpAudio: Buffer;
    try {
      await ttsSession.start();
      const producePreparedSpeech = (
        text: string,
        _language: string,
        onAudio: (audio: Buffer, final: boolean) => Promise<void>,
      ) => ttsSession.speak(text, onAudio);
      identityAudio = await prepareSpeech(
        greetingSegments.identity,
        context.language,
        producePreparedSpeech,
      );
      followUpAudio = await prepareSpeech(
        greetingSegments.followUp,
        context.language,
        producePreparedSpeech,
      );
    } finally {
      ttsSession.close();
    }
    if (!identityAudio.length || !followUpAudio.length) {
      throw new Error('TTS returned empty greeting audio');
    }
    context.preparedGreeting = {
      identityText: greetingSegments.identity,
      identityAudioBase64: identityAudio.toString('base64'),
      followUpText: greetingSegments.followUp,
      followUpAudioBase64: followUpAudio.toString('base64'),
    };
    logCallTiming('call_greeting_prebuild_completed', {
      durationMs: Math.round(performance.now() - greetingPrebuildStartedAt),
      audioBytes: identityAudio.length + followUpAudio.length,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'call_greeting_prebuild_failed',
      callId: call.id,
      timestamp: new Date().toISOString(),
      durationMs: Math.round(performance.now() - greetingPrebuildStartedAt),
      elapsedMs: Math.round(performance.now() - callStartedAt),
      message: error instanceof Error ? error.message : 'unknown error',
      fallback: 'generate greeting after call connects',
    }));
  }
  let providerCallId: string;
  let providerStatus: string | undefined;
  try {
    const redisWriteStartedAt = performance.now();
    logCallTiming('call_context_cache_write_started');
    const serializedContext = JSON.stringify(context);
    await redis.set(`agent-call:${call.id}`, serializedContext, 'EX', 14_400);
    logCallTiming('call_context_cache_write_completed', {
      durationMs: Math.round(performance.now() - redisWriteStartedAt),
      contextBytes: Buffer.byteLength(serializedContext),
      preparedGreeting: Boolean(context.preparedGreeting),
    });
    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.INITIATED, initiatedAt: new Date() },
    });
    const authId = requiredEnv('PLIVO_AUTH_ID');
    const endpoint = `https://api.plivo.com/v1/Account/${encodeURIComponent(authId)}/Call/`;
    // Synchronous machine detection delays answer; use machine_detection_url if voicemail detection is needed.
    const body = new URLSearchParams({
      from: requiredEnv('PLIVO_CALLER_ID'),
      to: normalizeIndianNumber(context.mobileNumber),
      answer_url: makeProviderCallbackUrl('/api/providers/plivo/answer', call.id, {
        sttLanguageCode: context.tenantSttLanguageCode ?? '__default__',
      }),
      answer_method: 'POST',
      ring_url: makeProviderCallbackUrl('/api/providers/plivo/callback', call.id),
      ring_method: 'POST',
      hangup_url: makeProviderCallbackUrl('/api/providers/plivo/callback', call.id),
      hangup_method: 'POST',
    });
    const credentials = Buffer.from(
      `${authId}:${requiredEnv('PLIVO_AUTH_TOKEN')}`,
    ).toString('base64');
    const providerRequestStartedAt = performance.now();
    logCallTiming('plivo_call_request_started');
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
    logCallTiming('plivo_call_request_responded', {
      durationMs: Math.round(performance.now() - providerRequestStartedAt),
      statusCode: response.status,
    });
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
    discardPrewarmedCallStt(call.id);
    logCallTiming('plivo_call_request_failed', {
      message: error instanceof Error ? error.message : 'unknown error',
    });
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

export function createCallWorker(
  connection: IORedis,
  prisma: PrismaClient,
  options: { agentStreamInSameProcess?: boolean } = {},
): Worker<CallJobData> {
  return new Worker<CallJobData>(
    'campaign-processing',
    (job) => placeCall(job, prisma, connection, options.agentStreamInSameProcess),
    { connection, concurrency: 1 },
  );
}
