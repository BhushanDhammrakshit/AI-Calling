import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CallOutcome } from '@prisma/client';
import { SarvamAI, SarvamAIClient } from 'sarvamai';
import {
  applyConversationTurn,
  buildSystemPrompt,
  ConversationStage,
  parseStructuredAiResponse,
  PaymentOutcome,
  StructuredAiResponse,
} from '@ai-calling/payment-workflow';
import { PrismaService } from '../prisma/prisma.service';
import { hasRecordedCallConsent } from '../customers/call-consent';
import {
  ChatWithAiDto,
  FinishAiTestDto,
  SpeechDto,
  StartAiTestDto,
} from './dto/chat-with-ai.dto';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface CustomerContext {
  customerName: string;
  mobileNumber: string;
  email: string | null;
  preferredLanguage: string | null;
  contractNumber: string | null;
  contractAmount: unknown;
  pendingAmount: unknown;
  dueDate: Date | null;
  paymentStatus: string;
  customerNotes: string | null;
  consentStatus: string | null;
  optedOutAt: Date | null;
}

export interface TestCallContext {
  callId: string;
  greeting: string;
  language: string;
  script: string;
  stage: ConversationStage;
  structured: StructuredAiResponse;
  silenceTimeoutMs: number;
}

interface OutcomeAnalysis {
  outcomeType: CallOutcome;
  outcome: string;
  summary: string;
  promisedAmount?: number;
  promisedAt?: Date;
  followUpAt?: Date;
}

const languageCodes: Record<string, string> = {
  Hindi: 'hi-IN',
  Marathi: 'mr-IN',
  English: 'en-IN',
  Gujarati: 'gu-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
  Kannada: 'kn-IN',
  Bengali: 'bn-IN',
};

function isTextToSpeechLanguage(value: string): value is SarvamAI.TextToSpeechLanguage {
  return Object.values(SarvamAI.TextToSpeechLanguage).some((language) => language === value);
}

function isTextToSpeechSpeaker(value: string): value is SarvamAI.TextToSpeechSpeaker {
  return Object.values(SarvamAI.TextToSpeechSpeaker).some((speaker) => speaker === value);
}

function isTextToSpeechModel(value: string): value is SarvamAI.TextToSpeechModel {
  return Object.values(SarvamAI.TextToSpeechModel).some((model) => model === value);
}

export function buildTestSystemPrompt(
  businessName: string,
  customer: CustomerContext,
  knowledgeBase: string,
  conversationHistory: ReadonlyArray<ChatMessage>,
  options: {
    language?: string;
    script?: string;
    identityVerified?: boolean;
    flowStage?: ConversationStage;
  } = {},
): string {
  const customerData = {
    name: customer.customerName,
    mobileNumber: customer.mobileNumber,
    email: customer.email,
    preferredLanguage: customer.preferredLanguage,
    contractNumber: customer.contractNumber,
    contractAmount: customer.contractAmount?.toString() ?? null,
    pendingAmount: customer.pendingAmount?.toString() ?? null,
    dueDate: customer.dueDate?.toISOString() ?? null,
    paymentStatus: customer.paymentStatus,
    notes: customer.customerNotes,
    callConsentStatus: customer.consentStatus,
    optedOutAt: customer.optedOutAt?.toISOString() ?? null,
  };
  return buildSystemPrompt({
    businessName,
    customerData,
    knowledgeBase,
    conversationHistory,
    currentDate: JSON.stringify({
      iso: new Date().toISOString(),
      timeZone: process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata',
    }),
    paymentExtensionLimit: getConfiguredNumber('PAYMENT_EXTENSION_LIMIT_DAYS', 30, 0),
    flowStage: options.flowStage ?? (options.identityVerified === false ? 'GREETING' : 'PAYMENT_REMINDER'),
  });
}

@Injectable()
export class AiTestService {
  constructor(private readonly prisma: PrismaService) {}

  async start(tenantId: string, dto: StartAiTestDto): Promise<TestCallContext> {
    const [tenant, customer] = await Promise.all([
      this.prisma.tenant.findFirst({ where: { id: tenantId } }),
      this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId, archivedAt: null },
      }),
    ]);
    if (!tenant) throw new NotFoundException('Workspace not found');
    if (!customer) throw new NotFoundException('Customer not found');
    if (!hasRecordedCallConsent(customer)) {
      throw new BadRequestException('The customer must have recorded call consent and must not have opted out');
    }

    let campaign: { id: string; script: string; language: string } | null = null;
    if (dto.campaignId) {
      campaign = await this.prisma.campaign.findFirst({
        where: { id: dto.campaignId, tenantId },
        select: { id: true, script: true, language: true },
      });
      if (!campaign) throw new NotFoundException('Campaign not found');
    }

    const language = campaign?.language ?? customer.preferredLanguage ?? tenant.preferredLanguage ?? 'English';
    const script = campaign?.script ?? 'Introduce the business and ask for the customer’s expected payment date.';
    const call = await this.prisma.call.create({
      data: {
        tenantId,
        customerId: customer.id,
        campaignId: campaign?.id,
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        identityVerified: true,
        conversationStage: 'GREETING',
      },
    });

    let greetingResponse: StructuredAiResponse;
    try {
      const generated = await this.generateReply([
        {
          role: 'system',
          content: buildTestSystemPrompt(tenant.name, customer, dto.knowledgeBase?.trim() ?? '', [], {
            language,
            script,
            identityVerified: false,
          }),
        },
        {
          role: 'user',
          content: 'Begin the test call now with a short introduction.',
        },
      ]);
      greetingResponse = generated ?? fallbackResponse(
        `नमस्कार ${customer.customerName.split(/\s+/)[0]}जी, मी ${tenant.name} मधून बोलत आहे.`,
        'GREETING',
      );
    } catch (error) {
      await this.prisma.call.update({
        where: { id: call.id },
        data: {
          status: 'FAILED',
          endedAt: new Date(),
          outcome: 'provider failed',
          outcomeType: CallOutcome.PROVIDER_FAILED,
          outcomeAt: new Date(),
          outcomeProcessedAt: new Date(),
          summary: 'The test call greeting could not be generated.',
        },
      });
      throw error;
    }

    const workflow = applyConversationTurn(
      'GREETING',
      '',
      greetingResponse,
      new Date(),
      process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata',
      getConfiguredNumber('PAYMENT_EXTENSION_LIMIT_DAYS', 30, 0),
      null,
    );
    await this.prisma.call.update({
      where: { id: call.id },
      data: {
        conversationStage: workflow.stage,
      },
    });

    return {
      callId: call.id,
      greeting: workflow.response.speech_text,
      language,
      script,
      stage: workflow.stage,
      structured: workflow.response,
      silenceTimeoutMs: getConfiguredNumber('CALL_SILENCE_TIMEOUT_MS', 2500, 250),
    };
  }

  async chat(tenantId: string, dto: ChatWithAiDto): Promise<{
    reply: string;
    optOut?: boolean;
    stage: ConversationStage;
    structured: StructuredAiResponse;
  }> {
    if (dto.messages[dto.messages.length - 1]?.role !== 'user') {
      throw new BadRequestException('The latest message must be from the user');
    }

    const [tenant, customer, call] = await Promise.all([
      this.prisma.tenant.findFirst({ where: { id: tenantId } }),
      this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId, archivedAt: null },
      }),
      dto.callId
        ? this.prisma.call.findFirst({
            where: { id: dto.callId, tenantId },
            include: { campaign: true },
          })
        : Promise.resolve(null),
    ]);
    if (!tenant) throw new NotFoundException('Workspace not found');
    if (!customer) throw new NotFoundException('Customer not found');
    if (dto.callId && (!call || call.customerId !== dto.customerId)) {
      throw new NotFoundException('Test call not found');
    }

    const conversationHistory = dto.messages.slice(0, -1);
    const latestMessage = dto.messages[dto.messages.length - 1];
    if (isOptOut(latestMessage.content)) {
      if (call) {
        await this.prisma.$transaction([
          this.prisma.customer.updateMany({
            where: { id: customer.id, tenantId },
            data: { optedOutAt: new Date(), consentStatus: 'OPTED_OUT' },
          }),
          this.prisma.call.updateMany({
            where: { id: call.id, tenantId },
            data: {
              status: 'COMPLETED',
              conversationStage: 'COMPLETED',
              endedAt: new Date(),
              outcome: 'opted out',
              outcomeType: CallOutcome.OPTED_OUT,
              outcomeAt: new Date(),
              outcomeProcessedAt: new Date(),
            },
          }),
        ]);
      }
      return {
        reply: optOutFarewell(call?.campaign?.language ?? customer.preferredLanguage ?? tenant.preferredLanguage ?? 'English'),
        ...(call ? { optOut: true } : {}),
        stage: 'COMPLETED',
        structured: fallbackResponse(
          optOutFarewell(call?.campaign?.language ?? customer.preferredLanguage ?? tenant.preferredLanguage ?? 'English'),
          'UNCLEAR_RESPONSE',
          'CONVERSATION_COMPLETED',
          'end_call',
        ),
      };
    }

    const language = call?.campaign?.language ?? customer.preferredLanguage ?? tenant.preferredLanguage ?? 'English';
    const script = call?.campaign?.script ?? 'Ask for the customer’s expected payment date.';
    const stage = call?.conversationStage ?? 'GREETING';
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: buildTestSystemPrompt(
          tenant.name,
          customer,
          dto.knowledgeBase?.trim() ?? '',
          conversationHistory,
          {
            language,
            script,
            identityVerified: true,
            flowStage: stage,
          },
        ),
      },
      latestMessage,
    ];
    const modelResponse = await this.generateReply(messages);
    const workflow = dto.silence && stage !== 'WAITING_FOR_CUSTOMER'
      ? {
          stage: 'COMPLETED' as ConversationStage,
          response: fallbackResponse(
            'ठीक आहे, मी तुम्हाला पुन्हा संपर्क करेन. धन्यवाद.',
            'NO_RESPONSE',
            'NO_RESPONSE',
            'end_call',
          ),
          promisedPaymentDate: call?.promisedPaymentDate?.toISOString().slice(0, 10) ?? null,
          paymentReason: call?.paymentReason ?? null,
          requiresFollowup: true,
          followUpReason: 'Customer did not respond.',
          paymentClaimedPaid: false,
          completed: true,
        }
      : applyConversationTurn(
          stage,
          dto.silence ? 'No customer response was captured.' : latestMessage.content,
          dto.silence && modelResponse ? { ...modelResponse, intent: 'NO_RESPONSE' } : modelResponse,
          new Date(),
          process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata',
          getConfiguredNumber('PAYMENT_EXTENSION_LIMIT_DAYS', 30, 0),
          call?.paymentReason ?? null,
        );
    const resolvedStage = workflow.stage;
    if (call) {
      await this.prisma.call.updateMany({
        where: { id: call.id, tenantId },
        data: {
        conversationStage: resolvedStage,
        promisedPaymentDate: workflow.promisedPaymentDate
          ? new Date(`${workflow.promisedPaymentDate}T00:00:00.000Z`)
          : undefined,
        paymentReason: workflow.paymentReason,
        paymentClaimedPaid: workflow.paymentClaimedPaid,
        requiresFollowup: workflow.requiresFollowup,
        followUpReason: workflow.followUpReason,
        ...(workflow.completed
          ? {
              status: 'COMPLETED',
              endedAt: new Date(),
              outcome: workflow.response.call_status.replaceAll('_', ' ').toLowerCase(),
              outcomeType: workflow.response.call_status as CallOutcome,
              outcomeAt: new Date(),
            }
          : {}),
        },
      });
    }
    return {
      reply: workflow.response.speech_text,
      stage: resolvedStage,
      structured: workflow.response,
    };
  }

  async finish(
    tenantId: string,
    dto: FinishAiTestDto,
  ): Promise<{ outcomeType: CallOutcome; outcome: string; summary: string }> {
    const call = await this.prisma.call.findFirst({
      where: { id: dto.callId, tenantId },
      include: { customer: true },
    });
    if (!call) throw new NotFoundException('Test call not found');
    if (call.outcomeProcessedAt) {
      return {
        outcomeType: call.outcomeType ?? CallOutcome.OTHER,
        outcome: call.outcome ?? 'other',
        summary: call.summary ?? 'The test call was already finalized.',
      };
    }

    const messages = dto.messages.map((message) => ({
      role: message.role,
      content: message.content,
    }));
    const analysis: OutcomeAnalysis = call.outcomeType
      ? {
          outcomeType: call.outcomeType,
          outcome: call.outcome ?? call.outcomeType.replaceAll('_', ' ').toLowerCase(),
          summary: call.summary ?? call.followUpReason ?? 'The structured payment reminder conversation completed.',
          promisedAt: call.promisedPaymentDate ?? undefined,
        }
      : await this.analyzeOutcome(messages);
    const endedAt = new Date();
    const durationSeconds = call.startedAt
      ? Math.max(0, Math.round((endedAt.getTime() - call.startedAt.getTime()) / 1000))
      : 0;
    const transcript = messages
      .map((message) => `${message.role === 'user' ? 'Customer' : 'AI'}: ${message.content}`)
      .join('\n');

    await this.prisma.$transaction(async (tx) => {
      await tx.call.update({
        where: { id: call.id },
        data: {
          status: 'COMPLETED',
          endedAt,
          durationSeconds,
          transcript,
          summary: analysis.summary,
          outcome: analysis.outcome,
          outcomeType: analysis.outcomeType,
          outcomeAt: endedAt,
          outcomeProcessedAt: new Date(),
        },
      });

      if (
        (analysis.outcomeType === CallOutcome.PROMISE_TO_PAY ||
          analysis.outcomeType === CallOutcome.PAYMENT_COMMITTED) &&
        analysis.promisedAt
      ) {
        const amount = analysis.promisedAmount ?? call.customer.pendingAmount?.toNumber();
        if (amount && amount > 0) {
          await tx.paymentCommitment.create({
            data: {
              tenantId,
              customerId: call.customerId,
              callId: call.id,
              amount,
              promisedAt: analysis.promisedAt,
            },
          });
          await tx.customer.updateMany({
            where: { id: call.customerId, tenantId },
            data: { paymentStatus: 'PROMISE_TO_PAY' },
          });
        }

        if (call.requiresFollowup) {
          const existing = await tx.followUp.findFirst({
            where: { callId: call.id, tenantId },
            select: { id: true },
          });
          if (!existing) {
            await tx.followUp.create({
              data: {
                tenantId,
                customerId: call.customerId,
                callId: call.id,
                dueAt: analysis.promisedAt ?? new Date(Date.now() + 86_400_000),
                note: call.followUpReason ?? `Follow up after call outcome: ${analysis.outcome}.`,
              },
            });
          }
        }
      }

      if (analysis.outcomeType === CallOutcome.OPTED_OUT) {
        await tx.customer.updateMany({
          where: { id: call.customerId, tenantId },
          data: { optedOutAt: call.customer.optedOutAt ?? endedAt, consentStatus: 'OPTED_OUT' },
        });
      }
    });

    return {
      outcomeType: analysis.outcomeType,
      outcome: analysis.outcome,
      summary: analysis.summary,
    };
  }

  async speech(dto: SpeechDto): Promise<{ audioBase64: string; contentType: string }> {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) {
      throw new ServiceUnavailableException('SARVAM_API_KEY is not configured');
    }

    const languageCode = languageCodes[dto.language] ?? 'en-IN';
    const speaker = process.env.SARVAM_TTS_SPEAKER ?? 'shubh_enhi_ads';
    const model = process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash';
    if (!isTextToSpeechLanguage(languageCode)) {
      throw new ServiceUnavailableException(`Unsupported TTS language: ${languageCode}`);
    }
    if (!isTextToSpeechSpeaker(speaker)) {
      throw new ServiceUnavailableException('SARVAM_TTS_SPEAKER is invalid');
    }
    if (!isTextToSpeechModel(model)) {
      throw new ServiceUnavailableException('SARVAM_TTS_MODEL is invalid');
    }

    let audio: ArrayBuffer;
    try {
      const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });
      const response = await client.textToSpeech.convertStream({
        text: dto.text,
        language_code: languageCode,
        speaker,
        model,
        pace: 1,
        speech_sample_rate: 24000,
      });
      audio = await response.arrayBuffer();
    } catch {
      throw new BadGatewayException('The voice service could not be reached');
    }

    if (!audio.byteLength) {
      throw new BadGatewayException('The voice service returned no audio');
    }

    return {
      audioBase64: Buffer.from(audio).toString('base64'),
      contentType: 'audio/mpeg',
    };
  }

  private async generateReply(messages: ChatMessage[]): Promise<StructuredAiResponse | null> {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) {
      throw new ServiceUnavailableException('SARVAM_API_KEY is not configured');
    }

    let response: Response;
    try {
      response = await fetch('https://api.sarvam.ai/v2/chat/completions', {
        method: 'POST',
        headers: {
          'api-subscription-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: process.env.SARVAM_CHAT_MODEL ?? 'sarvam-105b-conversations',
          messages,
          max_tokens: 90,
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new BadGatewayException('The AI service could not be reached');
    }

    if (!response.ok) {
      throw new BadGatewayException(`The AI service returned HTTP ${response.status}`);
    }
    const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = result.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new BadGatewayException('The AI service returned an empty reply');
    }
    return parseStructuredAiResponse(content.slice(0, 2000));
  }

  private async analyzeOutcome(messages: ChatMessage[]): Promise<OutcomeAnalysis> {
    const fallback = this.fallbackOutcome(messages);
    if (messages.some((message) => message.role === 'user' && isOptOut(message.content))) {
      return {
        outcomeType: CallOutcome.OPTED_OUT,
        outcome: 'opted out',
        summary: 'The customer requested no further calls.',
      };
    }
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) return fallback;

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
                'Return only JSON with keys outcomeType, summary, promisedAmount, promisedAt, followUpAt.',
                'outcomeType must be one of PROMISE_TO_PAY, PAYMENT_DISPUTED, CALLBACK_REQUESTED, INFORMATION_PROVIDED, NO_RESPONSE, OPTED_OUT, PROVIDER_FAILED, OTHER.',
                'Use null for unavailable values and ISO-8601 dates. Do not invent information.',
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
      if (!response.ok) throw new Error(`AI outcome analysis returned HTTP ${response.status}`);
      const result = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = result.choices?.[0]?.message?.content;
      if (!content) throw new Error('AI outcome analysis returned no content');
      const parsed = JSON.parse(content.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()) as Record<string, unknown>;
      const rawOutcome = typeof parsed.outcomeType === 'string' ? parsed.outcomeType : '';
      const outcomeType = Object.values(CallOutcome).includes(rawOutcome as CallOutcome)
        ? rawOutcome as CallOutcome
        : fallback.outcomeType;
      return {
        outcomeType,
        outcome: outcomeType.replaceAll('_', ' ').toLowerCase(),
        summary: typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 4000)
          : fallback.summary,
        promisedAmount: parsePositiveNumber(parsed.promisedAmount),
        promisedAt: parseDate(parsed.promisedAt),
        followUpAt: parseDate(parsed.followUpAt),
      };
    } catch {
      return fallback;
    }
  }

  private fallbackOutcome(messages: ChatMessage[]): OutcomeAnalysis {
    const hasCustomerSpeech = messages.some((message) => message.role === 'user');
    const outcomeType = hasCustomerSpeech ? CallOutcome.OTHER : CallOutcome.NO_RESPONSE;
    return {
      outcomeType,
      outcome: outcomeType.replaceAll('_', ' ').toLowerCase(),
      summary: hasCustomerSpeech
        ? 'The test call ended. Automated outcome analysis was unavailable.'
        : 'No customer response was captured.',
    };
  }
}

function isOptOut(text: string): boolean {
  return /\b(stop|don't call|do not call|remove me|opt[ -]?out|unsubscribe)\b|कॉल मत|फोन मत|बंद करो|फिर मत|फोन करू नका|कॉल करू नका|કૉલ ન કરો|કોલ ન કરો|அழைக்காதீர்கள்|மீண்டும் அழைக்காதீர்கள்|కాల్ చేయకండి|మళ్లీ కాల్ చేయకండి|ಕರೆ ಮಾಡಬೇಡಿ|ಮತ್ತೆ ಕರೆ ಮಾಡಬೇಡಿ|ফোন করবেন না|কল করবেন না/i.test(text);
}

function optOutFarewell(language: string): string {
  const messages: Record<string, string> = {
    Hindi: 'ठीक है। मैं दर्ज करूंगा कि आप आगे कॉल नहीं चाहते। धन्यवाद।',
    Marathi: 'ठीक आहे. तुम्हाला पुढे कॉल नको आहेत हे मी नोंदवतो. धन्यवाद.',
    Gujarati: 'બરાબર. તમને આગળથી કૉલ ન જોઈએ તે હું નોંધું છું. આભાર.',
    Tamil: 'சரி. இனி அழைப்புகள் வேண்டாம் என்பதை பதிவு செய்கிறேன். நன்றி.',
    Telugu: 'సరే. ఇకపై కాల్స్ వద్దని నమోదు చేస్తాను. ధన్యవాదాలు.',
    Kannada: 'ಸರಿ. ಇನ್ನು ಕರೆ ಬೇಡವೆಂದು ದಾಖಲಿಸುತ್ತೇನೆ. ಧನ್ಯವಾದಗಳು.',
    Bengali: 'ঠিক আছে। আর কল চান না বলে নথিভুক্ত করছি। ধন্যবাদ।',
    English: 'I understand. I will note that you do not want further calls. Goodbye.',
  };
  return messages[language] ?? messages.English;
}

function fallbackResponse(
  speechText: string,
  intent: StructuredAiResponse['intent'],
  callStatus: PaymentOutcome = 'CONVERSATION_COMPLETED',
  nextAction: StructuredAiResponse['next_action'] = 'wait',
): StructuredAiResponse {
  return {
    speech_text: speechText,
    intent,
    payment_date: null,
    payment_reason: null,
    call_status: callStatus,
    next_action: nextAction,
    requires_followup: false,
  };
}

function getConfiguredNumber(name: string, fallback: number, minimum: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= minimum ? value : fallback;
}

function parsePositiveNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}
