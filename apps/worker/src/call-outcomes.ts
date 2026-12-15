import { CallOutcome, CallStatus, PrismaClient } from '@prisma/client';

interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CallOutcomeAnalysis {
  outcomeType: CallOutcome;
  outcome: string;
  summary: string;
  promisedAmount?: number;
  promisedAt?: Date;
  followUpAt?: Date;
}

interface FinalizeCallInput {
  callId: string;
  tenantId: string;
  customerId: string;
  messages: ConversationMessage[];
  fallbackOutcome?: CallOutcome;
  workflowOutcome?: {
    conversationStage: string;
    promisedPaymentDate: string | null;
    paymentReason: string | null;
    paymentClaimedPaid: boolean;
    requiresFollowup: boolean;
    followUpReason: string | null;
  };
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

function parseOptionalDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseOptionalAmount(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : undefined;
}

function outcomeLabel(outcomeType: CallOutcome): string {
  return outcomeType.replaceAll('_', ' ').toLowerCase();
}

function fallbackAnalysis(messages: ConversationMessage[], fallbackOutcome?: CallOutcome): CallOutcomeAnalysis {
  const transcript = messages.map((message) => message.content).join(' ').trim();
  return {
    outcomeType: fallbackOutcome ?? (transcript ? CallOutcome.OTHER : CallOutcome.NO_RESPONSE),
    outcome: outcomeLabel(fallbackOutcome ?? (transcript ? CallOutcome.OTHER : CallOutcome.NO_RESPONSE)),
    summary: transcript
      ? 'The call ended. Automated outcome analysis was unavailable.'
      : 'No customer response was captured.',
  };
}

export async function analyzeCallOutcome(
  messages: ConversationMessage[],
  fallbackOutcome?: CallOutcome,
): Promise<CallOutcomeAnalysis> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) return fallbackAnalysis(messages, fallbackOutcome);

  const transcript = messages
    .map((message) => `${message.role === 'user' ? 'Customer' : 'AI'}: ${message.content}`)
    .join('\n');

  try {
    const response = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.SARVAM_CHAT_MODEL ?? 'sarvam-105b-conversations',
        messages: [
          {
            role: 'system',
            content: [
              'Analyze a completed customer outreach call.',
              'Return only JSON with keys: outcomeType, summary, promisedAmount, promisedAt, followUpAt.',
              'outcomeType must be one of PAYMENT_COMMITTED, PAYMENT_CLAIMED_PAID, CUSTOMER_REFUSED, REQUIRES_REVIEW, FOLLOW_UP_REQUIRED, NO_RESPONSE, CALL_DISCONNECTED, CONVERSATION_COMPLETED, OPTED_OUT, PROVIDER_FAILED, OTHER.',
              'Use null for unavailable values. Use ISO-8601 dates. Do not invent a promise, amount, or date.',
              'The summary must be concise and factual. Never include secrets or payment credentials.',
            ].join(' '),
          },
          { role: 'user', content: transcript || 'No customer speech was captured.' },
        ],
        max_tokens: 300,
        temperature: 0,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Sarvam outcome analysis returned HTTP ${response.status}`);

    const result = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = result.choices?.[0]?.message?.content;
    if (!content) throw new Error('Sarvam outcome analysis returned no content');

    const parsed = parseJsonObject(content);
    const rawOutcome = typeof parsed.outcomeType === 'string' ? parsed.outcomeType : '';
    const outcomeType = Object.values(CallOutcome).includes(rawOutcome as CallOutcome)
      ? rawOutcome as CallOutcome
      : fallbackOutcome ?? CallOutcome.OTHER;
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 4000)
      : fallbackAnalysis(messages, outcomeType).summary;

    return {
      outcomeType,
      outcome: outcomeLabel(outcomeType),
      summary,
      promisedAmount: parseOptionalAmount(parsed.promisedAmount),
      promisedAt: parseOptionalDate(parsed.promisedAt),
      followUpAt: parseOptionalDate(parsed.followUpAt),
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: 'call_outcome_analysis_failed',
      message: error instanceof Error ? error.message : 'unknown error',
    }));
    return fallbackAnalysis(messages, fallbackOutcome);
  }
}

function nextBusinessDay(from: Date): Date {
  const date = new Date(from);
  date.setUTCDate(date.getUTCDate() + 1);
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) {
    date.setUTCDate(date.getUTCDate() + 1);
  }
  date.setUTCHours(10, 0, 0, 0);
  return date;
}

export async function finalizeCallOutcome(
  prisma: PrismaClient,
  input: FinalizeCallInput,
): Promise<void> {
  const call = await prisma.call.findFirst({
    where: { id: input.callId, tenantId: input.tenantId },
    include: { customer: true },
  });
  if (!call || call.outcomeProcessedAt) return;

  const transcript = input.messages
    .map((message) => `${message.role === 'user' ? 'Customer' : 'AI'}: ${message.content}`)
    .join('\n');
  const analysis = input.workflowOutcome
    ? {
        outcomeType: input.fallbackOutcome ?? (
          call.outcomeType ?? CallOutcome.CONVERSATION_COMPLETED
        ),
        outcome: outcomeLabel(input.fallbackOutcome ?? call.outcomeType ?? CallOutcome.CONVERSATION_COMPLETED),
        summary: input.workflowOutcome.followUpReason ?? 'The structured payment reminder conversation completed.',
        promisedAt: input.workflowOutcome.promisedPaymentDate
          ? new Date(`${input.workflowOutcome.promisedPaymentDate}T00:00:00.000Z`)
          : undefined,
      }
    : await analyzeCallOutcome(input.messages, input.fallbackOutcome);
  const outcomeAt = call.endedAt ?? new Date();
  const processedAt = new Date();

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.call.updateMany({
      where: {
        id: input.callId,
        tenantId: input.tenantId,
        outcomeProcessedAt: null,
      },
      data: {
        transcript,
        summary: analysis.summary,
        outcome: analysis.outcome,
        outcomeType: analysis.outcomeType,
        conversationStage: input.workflowOutcome?.conversationStage as never,
        promisedPaymentDate: analysis.promisedAt,
        paymentReason: input.workflowOutcome?.paymentReason,
        paymentClaimedPaid: input.workflowOutcome?.paymentClaimedPaid,
        requiresFollowup: input.workflowOutcome?.requiresFollowup,
        followUpReason: input.workflowOutcome?.followUpReason,
        outcomeAt,
        outcomeProcessedAt: processedAt,
      },
    });
    if (claimed.count === 0) return;

    if (analysis.outcomeType !== CallOutcome.PROVIDER_FAILED) {
      await tx.call.updateMany({
        where: {
          id: input.callId,
          tenantId: input.tenantId,
          status: {
            notIn: [
              CallStatus.COMPLETED,
              CallStatus.FAILED,
              CallStatus.BUSY,
              CallStatus.NO_ANSWER,
              CallStatus.CANCELLED,
            ],
          },
        },
        data: { status: CallStatus.COMPLETED },
      });
    }

    if (
      (analysis.outcomeType === CallOutcome.PROMISE_TO_PAY ||
        analysis.outcomeType === CallOutcome.PAYMENT_COMMITTED) &&
      analysis.promisedAt
    ) {
      const amount = analysis.promisedAmount ?? call.customer.pendingAmount?.toNumber();
      if (amount && amount > 0) {
        const existing = await tx.paymentCommitment.findFirst({
          where: { callId: input.callId, tenantId: input.tenantId },
          select: { id: true },
        });
        if (!existing) {
          await tx.paymentCommitment.create({
            data: {
              tenantId: input.tenantId,
              customerId: input.customerId,
              callId: input.callId,
              amount,
              promisedAt: analysis.promisedAt,
            },
          });
        }
        await tx.customer.updateMany({
          where: { id: input.customerId, tenantId: input.tenantId },
          data: { paymentStatus: 'PROMISE_TO_PAY' },
        });
      }
    }

    const actionableOutcomes: CallOutcome[] = [
      CallOutcome.PROMISE_TO_PAY,
      CallOutcome.PAYMENT_COMMITTED,
      CallOutcome.PAYMENT_DISPUTED,
      CallOutcome.CALLBACK_REQUESTED,
      CallOutcome.NO_RESPONSE,
      CallOutcome.PAYMENT_CLAIMED_PAID,
      CallOutcome.CUSTOMER_REFUSED,
      CallOutcome.REQUIRES_REVIEW,
      CallOutcome.FOLLOW_UP_REQUIRED,
      CallOutcome.CALL_DISCONNECTED,
    ];
    if (actionableOutcomes.includes(analysis.outcomeType)) {
      const existing = await tx.followUp.findFirst({
        where: { callId: input.callId, tenantId: input.tenantId },
        select: { id: true },
      });
      if (!existing) {
        const dueAt = analysis.followUpAt ??
          ((analysis.outcomeType === CallOutcome.PROMISE_TO_PAY ||
            analysis.outcomeType === CallOutcome.PAYMENT_COMMITTED) &&
            analysis.promisedAt
            ? analysis.promisedAt
            : nextBusinessDay(outcomeAt));
        await tx.followUp.create({
          data: {
            tenantId: input.tenantId,
            customerId: input.customerId,
            callId: input.callId,
            dueAt,
            note: `Follow up after call outcome: ${analysis.outcome}.`,
          },
        });
      }
      const earliest = await tx.followUp.findFirst({
        where: { tenantId: input.tenantId, customerId: input.customerId, status: 'PENDING' },
        orderBy: { dueAt: 'asc' },
        select: { dueAt: true },
      });
      await tx.customer.updateMany({
        where: { id: input.customerId, tenantId: input.tenantId },
        data: { nextFollowUpDate: earliest?.dueAt ?? null },
      });
    }
  });
}
