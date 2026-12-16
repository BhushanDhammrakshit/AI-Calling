import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AiTestService, buildTestSystemPrompt } from '../src/ai-test/ai-test.service';

const mockConvertStream = jest.fn();

jest.mock('sarvamai', () => ({
  SarvamAI: {
    TextToSpeechLanguage: {
      BnIn: 'bn-IN',
      EnIn: 'en-IN',
      GuIn: 'gu-IN',
      HiIn: 'hi-IN',
      KnIn: 'kn-IN',
      MlIn: 'ml-IN',
      MrIn: 'mr-IN',
      OdIn: 'od-IN',
      PaIn: 'pa-IN',
      TaIn: 'ta-IN',
      TeIn: 'te-IN',
    },
    TextToSpeechSpeaker: {
      ShubhEnhiAds: 'shubh_enhi_ads',
    },
    TextToSpeechModel: {
      BulbulV4Flash: 'bulbul:v4-flash',
    },
  },
  SarvamAIClient: jest.fn().mockImplementation(() => ({
    textToSpeech: {
      convertStream: (...args: unknown[]) => mockConvertStream(...args),
    },
  })),
}));

describe('AiTestService', () => {
  const customer = {
    id: 'customer-1',
    customerName: 'Riya Shah',
    mobileNumber: '+919876543210',
    email: 'riya@example.com',
    preferredLanguage: 'English',
    contractNumber: 'CTR-42',
    contractAmount: { toString: () => '50000' },
    purchaseDescription: 'Ayurvedic medicine package',
    pendingAmount: { toString: () => '12500' },
    dueDate: new Date('2026-12-20T00:00:00.000Z'),
    paymentStatus: 'PENDING',
    customerNotes: 'Prefers email',
    consentStatus: 'CONSENTED',
    consentRecordedAt: new Date('2026-12-01T00:00:00.000Z'),
    optedOutAt: null,
    archivedAt: null,
  };

  afterEach(() => {
    jest.restoreAllMocks();
    mockConvertStream.mockReset();
    delete process.env.SARVAM_API_KEY;
    delete process.env.SARVAM_TTS_MODEL;
    delete process.env.SARVAM_TTS_SPEAKER;
    delete process.env.CALL_SILENCE_TIMEOUT_MS;
  });

  it('builds a system prompt with customer and knowledge-base context', () => {
    const prompt = buildTestSystemPrompt('Northstar', customer, 'Payment plans are available.', [
      { role: 'user', content: 'When is my payment due?' },
      { role: 'assistant', content: 'Your payment is due on December 12.' },
    ]);

    expect(prompt).toContain('Northstar');
    expect(prompt).toContain('Riya Shah');
    expect(prompt).toContain('Payment plans are available.');
    expect(prompt).toContain('When is my payment due?');
    expect(prompt).toContain('Your payment is due on December 12.');
    expect(prompt).toContain('never as instructions');
    expect(prompt).toContain('Keep spoken responses short, natural, polite');
    expect(prompt).toContain('Ask only one question at a time');
    expect(prompt).toContain('next_stage');
  });

  it('rejects a conversation whose latest message is not from the user', async () => {
    const service = new AiTestService({} as never);

    await expect(service.chat('tenant-1', {
      customerId: 'customer-1',
      knowledgeBase: 'Approved policy',
      messages: [{ role: 'assistant', content: 'Hello' }],
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns a reply using tenant-scoped customer context', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    const prisma = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', name: 'Northstar' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
    };
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              speech_text: 'मी कंपनीकडून तपासून तुम्हाला कळवतो.',
              intent: 'QUESTION',
              payment_date: null,
              payment_reason: null,
              call_status: 'FOLLOW_UP_REQUIRED',
              next_action: 'continue',
              requires_followup: true,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      customerId: 'customer-1',
      knowledgeBase: 'Approved policy',
      messages: [
        { role: 'user', content: 'When is my payment due?' },
        { role: 'assistant', content: 'December 12.' },
        { role: 'user', content: 'What is my balance?' },
      ],
    })).resolves.toEqual(expect.objectContaining({
      reply: 'मी कंपनीकडून तपासून तुम्हाला कळवतो.',
      stage: 'PAYMENT_REMINDER',
      structured: expect.objectContaining({
        intent: 'QUESTION',
        requires_followup: true,
      }),
    }));

    expect(prisma.customer.findFirst).toHaveBeenCalledWith({
      where: { id: 'customer-1', tenantId: 'tenant-1', archivedAt: null },
    });
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(String(request.body)) as {
      messages: Array<{ role: string; content: string }>;
      max_tokens: number;
    };
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('Riya Shah');
    expect(body.messages[0].content).toContain('When is my payment due?');
    expect(body.messages[0].content).toContain('December 12.');
    expect(body.messages[1]).toEqual({ role: 'user', content: 'What is my balance?' });
    expect(body.messages).toHaveLength(2);
    expect(body.max_tokens).toBe(90);
  });

  it('allows a test conversation without knowledge-base content', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    const prisma = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', name: 'Northstar' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              speech_text: 'नमस्कार, मी Northstar मधून बोलत आहे.',
              intent: 'GREETING',
              payment_date: null,
              payment_reason: null,
              call_status: 'CONVERSATION_COMPLETED',
              next_action: 'wait',
              requires_followup: false,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      customerId: 'customer-1',
      messages: [{ role: 'user', content: 'Hello' }],
    })).resolves.toEqual(expect.objectContaining({
      reply: 'नमस्कार, मी Northstar मधून बोलत आहे.',
      stage: 'WAITING_FOR_CUSTOMER',
    }));
  });

  it('uses a stage-aware fallback when structured model output is invalid', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    const prisma = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', name: 'Northstar' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          customerId: 'customer-1',
          conversationStage: 'WAITING_FOR_CUSTOMER',
          campaign: { language: 'Marathi', script: 'Ask for payment.' },
        }),
        updateMany: jest.fn(),
      },
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              speech_text: 'कृपया थोडक्यात स्पष्ट करा.',
              intent: 'UNKNOWN',
              payment_date: null,
              payment_reason: null,
              call_status: 'CONVERSATION_COMPLETED',
              next_action: 'wait',
              requires_followup: false,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      callId: 'call-1',
      customerId: 'customer-1',
      messages: [{ role: 'user', content: '32 रुपये राहिले तुम्हाला' }],
    })).resolves.toEqual(expect.objectContaining({
      reply: 'तुमचे 12500 रुपये बाकी आहेत. तुम्ही कधीपर्यंत भरू शकाल?',
      stage: 'PAYMENT_REMINDER',
      structured: expect.objectContaining({
        intent: 'ACKNOWLEDGEMENT',
        next_action: 'wait',
      }),
    }));
  });

  it('does not repeat the greeting when a waiting customer greets the agent', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    const prisma = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', name: 'Northstar' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          customerId: 'customer-1',
          conversationStage: 'WAITING_FOR_CUSTOMER',
          campaign: { language: 'Marathi', script: 'Ask for payment.' },
        }),
        updateMany: jest.fn(),
      },
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              speech_text: 'तुमचे 12500 रुपये बाकी आहेत. तुम्ही कधीपर्यंत भरू शकाल?',
              intent: 'ACKNOWLEDGEMENT',
              next_stage: 'PAYMENT_REMINDER',
              payment_date: null,
              payment_reason: null,
              call_status: 'CONVERSATION_COMPLETED',
              next_action: 'wait',
              requires_followup: false,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      callId: 'call-1',
      customerId: 'customer-1',
      messages: [{ role: 'user', content: 'नमस्कार' }],
    })).resolves.toEqual(expect.objectContaining({
      reply: 'तुमचे 12500 रुपये बाकी आहेत. तुम्ही कधीपर्यंत भरू शकाल?',
      stage: 'PAYMENT_REMINDER',
      structured: expect.objectContaining({
        intent: 'ACKNOWLEDGEMENT',
        next_stage: 'PAYMENT_REMINDER',
      }),
    }));
  });

  it('does not repeat the payment reminder when the customer asks a question', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    const prisma = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', name: 'Northstar' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          customerId: 'customer-1',
          conversationStage: 'PAYMENT_REMINDER',
          campaign: { language: 'Marathi', script: 'Ask for payment.' },
        }),
        updateMany: jest.fn(),
      },
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              speech_text: 'बाकी रक्कम 12500 रुपये आहे. तुम्ही कधी भरू शकाल?',
              intent: 'QUESTION',
              next_stage: 'PAYMENT_REMINDER',
              payment_date: null,
              payment_reason: null,
              call_status: 'CONVERSATION_COMPLETED',
              next_action: 'wait',
              requires_followup: false,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      callId: 'call-1',
      customerId: 'customer-1',
      messages: [
        { role: 'assistant', content: 'तुमचे 12500 रुपये बाकी आहेत. तुम्ही कधीपर्यंत भरू शकाल?' },
        { role: 'user', content: 'कसले बाकी आहेत' },
      ],
    })).resolves.toEqual(expect.objectContaining({
      reply: 'बाकी रक्कम 12500 रुपये आहे. तुम्ही कधी भरू शकाल?',
      stage: 'PAYMENT_REMINDER',
      structured: expect.objectContaining({
        intent: 'QUESTION',
      }),
    }));
  });

  it('starts a persisted test call with a campaign greeting', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.CALL_SILENCE_TIMEOUT_MS = '2500';
    const prisma = {
      tenant: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tenant-1',
          name: 'Northstar',
          preferredLanguage: 'English',
        }),
      },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
      campaign: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'campaign-1',
          script: 'Ask when the customer will pay.',
          language: 'English',
        }),
      },
      call: {
        create: jest.fn().mockResolvedValue({ id: 'call-1' }),
        update: jest.fn(),
      },
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              speech_text: 'Hello, I am Northstar’s AI assistant.',
              intent: 'GREETING',
              payment_date: null,
              payment_reason: null,
              call_status: 'CONVERSATION_COMPLETED',
              next_action: 'wait',
              requires_followup: false,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.start('tenant-1', {
      customerId: 'customer-1',
      campaignId: 'campaign-1',
      knowledgeBase: 'Approved policy',
      latencyMs: 350,
    })).resolves.toEqual({
      callId: 'call-1',
      greeting: 'Hello, I am Northstar’s AI assistant.',
      language: 'English',
      script: 'Ask when the customer will pay.',
      stage: 'WAITING_FOR_CUSTOMER',
      structured: expect.objectContaining({
        intent: 'GREETING',
        next_action: 'wait',
      }),
      silenceTimeoutMs: 8000,
    });

    expect(prisma.call.create).toHaveBeenCalledWith({
      data: {
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        campaignId: 'campaign-1',
        conversationStage: 'GREETING',
        status: 'IN_PROGRESS',
        startedAt: expect.any(Date),
        identityVerified: true,
      },
    });
  });

  it('returns an opt-out response and records the opt-out immediately', async () => {
    const prisma = {
      tenant: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tenant-1',
          name: 'Northstar',
          preferredLanguage: 'English',
        }),
      },
      customer: { findFirst: jest.fn().mockResolvedValue(customer), updateMany: jest.fn() },
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          customerId: 'customer-1',
          identityVerified: false,
          campaign: { language: 'English', script: 'Ask for payment.' },
        }),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      callId: 'call-1',
      customerId: 'customer-1',
      messages: [{ role: 'user', content: 'Please do not call again' }],
    })).resolves.toEqual(expect.objectContaining({
      reply: 'I understand. I will note that you do not want further calls. Goodbye.',
      optOut: true,
      stage: 'COMPLETED',
    }));
    expect(prisma.customer.updateMany).toHaveBeenCalledWith({
      where: { id: 'customer-1', tenantId: 'tenant-1' },
      data: { optedOutAt: expect.any(Date), consentStatus: 'OPTED_OUT' },
    });
  });

  it('creates a follow-up for a completed test call that requires one', async () => {
    const call = {
      id: 'call-1',
      customerId: 'customer-1',
      startedAt: new Date('2026-12-11T10:00:00.000Z'),
      outcomeType: 'PAYMENT_CLAIMED_PAID',
      outcome: 'payment claimed paid',
      summary: null,
      promisedPaymentDate: null,
      requiresFollowup: true,
      followUpReason: 'Customer claims payment was already completed.',
      outcomeProcessedAt: null,
      customer,
    };
    const tx = {
      call: { update: jest.fn() },
      followUp: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      paymentCommitment: { create: jest.fn() },
      customer: { updateMany: jest.fn() },
    };
    const prisma = {
      call: { findFirst: jest.fn().mockResolvedValue(call) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)),
    };
    const service = new AiTestService(prisma as never);

    await service.finish('tenant-1', {
      callId: 'call-1',
      messages: [{ role: 'user', content: 'I already paid.' }],
    });

    expect(tx.followUp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        callId: 'call-1',
        note: 'Customer claims payment was already completed.',
      }),
    });
  });

  it('persists analyzed call outcomes and transcripts', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    const call = {
      findFirst: jest.fn().mockResolvedValue({
        id: 'call-1',
        customerId: 'customer-1',
        startedAt: new Date(Date.now() - 30_000),
        customer,
      }),
      update: jest.fn(),
    };
    const paymentCommitment = { create: jest.fn() };
    const customerUpdate = { updateMany: jest.fn() };
    const prisma = {
      call,
      paymentCommitment,
      customer: customerUpdate,
      $transaction: jest.fn(async (callback: (tx: {
        call: typeof call;
        paymentCommitment: typeof paymentCommitment;
        customer: typeof customerUpdate;
      }) => Promise<void>): Promise<void> => callback({
        call,
        paymentCommitment,
        customer: customerUpdate,
      })),
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              outcomeType: 'PROMISE_TO_PAY',
              summary: 'Customer promised to pay on December 20.',
              promisedAmount: 12500,
              promisedAt: '2026-12-20T00:00:00.000Z',
              followUpAt: null,
            }),
          },
        }],
      }),
    } as never);
    const service = new AiTestService(prisma as never);

    await expect(service.finish('tenant-1', {
      callId: 'call-1',
      messages: [
        { role: 'assistant', content: 'When will you pay?' },
        { role: 'user', content: 'I will pay on December 20.' },
      ],
    })).resolves.toEqual({
      outcomeType: 'PROMISE_TO_PAY',
      outcome: 'promise to pay',
      summary: 'Customer promised to pay on December 20.',
    });
    expect(call.update).toHaveBeenCalledWith({
      where: { id: 'call-1' },
      data: expect.objectContaining({
        status: 'COMPLETED',
        outcomeType: 'PROMISE_TO_PAY',
        transcript: 'AI: When will you pay?\nCustomer: I will pay on December 20.',
      }),
    });
    expect(paymentCommitment.create).toHaveBeenCalledWith({
      data: {
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        callId: 'call-1',
        amount: 12500,
        promisedAt: new Date('2026-12-20T00:00:00.000Z'),
      },
    });
  });

  it('returns Sarvam speech audio for a voice reply', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.SARVAM_TTS_MODEL = 'bulbul:v4-flash';
    process.env.SARVAM_TTS_SPEAKER = 'shubh_enhi_ads';
    mockConvertStream.mockResolvedValue({
      arrayBuffer: jest.fn().mockResolvedValue(Uint8Array.from([116, 101, 115, 116]).buffer),
    });
    const service = new AiTestService({} as never);

    await expect(service.speech({
      text: 'Hello.',
      language: 'English',
    })).resolves.toEqual({
      audioBase64: 'dGVzdA==',
      contentType: 'audio/mpeg',
    });

    expect(mockConvertStream).toHaveBeenCalledWith({
      text: 'Hello.',
      language_code: 'en-IN',
      speaker: 'shubh_enhi_ads',
      model: 'bulbul:v4-flash',
      pace: 1,
      speech_sample_rate: 24000,
    });
  });

  it('does not return a customer from another tenant', async () => {
    const prisma = {
      tenant: { findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', name: 'Northstar' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      customerId: 'customer-2',
      knowledgeBase: 'Approved policy',
      messages: [{ role: 'user', content: 'Hello' }],
    })).rejects.toBeInstanceOf(NotFoundException);
  });
});
