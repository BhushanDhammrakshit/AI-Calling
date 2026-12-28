import { EventEmitter } from 'node:events';
import {
  applyConversationTurn,
  buildSystemPrompt,
  resolvePaymentDate,
  StructuredAiResponse,
} from '@ai-calling/payment-workflow';
import {
  createPlivoMessageBuffer,
  fallbackStructuredResponse,
  generateReply,
} from '../../worker/src/agent-stream';
import {
  advanceUnproductiveTurns,
  BargeInDetector,
  buildCallOpeningSegments,
  buildCallOpeningText,
  buildPaymentCallDateContext,
  finishCallAfterSpeech,
  InitialGreetingTranscriptGate,
  invalidateSpeechGeneration,
  isClearAffirmativeConfirmation,
  InterruptedSpeechTracker,
  isEchoLikeOrTooShortTranscript,
  isGreetingOnlyTranscript,
  isTranscriptAcceptable,
  isWrongRecipientResponse,
  MAX_UNPRODUCTIVE_TURNS,
  mergeTranscriptFragments,
  PlaybackCheckpointTracker,
  SilenceRetryTracker,
  TranscriptTurnBuffer,
  TRANSCRIPT_DEBOUNCE_MS,
} from '../../worker/src/voice-dialogue';

const callDate = new Date('2026-12-16T12:00:00.000Z');

describe('AgentStream transcript turns', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('merges STT fragments and flushes once after the debounce window', () => {
    jest.useFakeTimers();
    const utterances: string[] = [];
    const buffer = new TranscriptTurnBuffer((text) => utterances.push(text));

    buffer.add('I have problems at home');
    buffer.add('I have problems at home, I need time');
    jest.advanceTimersByTime(TRANSCRIPT_DEBOUNCE_MS - 1);
    expect(utterances).toEqual([]);
    jest.advanceTimersByTime(1);

    expect(utterances).toEqual(['I have problems at home, I need time']);
    expect(mergeTranscriptFragments('4-5', 'months')).toBe('4-5 months');
  });

  it('holds the first customer transcript until the greeting audio finishes', () => {
    const gate = new InitialGreetingTranscriptGate<string>();

    expect(gate.enqueue('hello')).toBe(true);
    expect(gate.hasStarted).toBe(false);
    expect(gate.start()).toBe(true);
    expect(gate.isPlaying).toBe(true);
    expect(gate.enqueue('second utterance')).toBe(false);
    expect(gate.complete()).toBe('hello');
    expect(gate.shouldQueueTranscript).toBe(false);
    expect(gate.enqueue('I can pay Friday')).toBe(false);

    const transcriptAfterVadEnd = new InitialGreetingTranscriptGate<string>();
    expect(transcriptAfterVadEnd.start()).toBe(true);
    expect(transcriptAfterVadEnd.enqueue('hello')).toBe(true);
    expect(transcriptAfterVadEnd.complete()).toBe('hello');
  });

  it('filters greeting-only words and their repeats without filtering real replies', () => {
    for (const text of ['hello', 'Hello, hello!', 'हॅलो', 'हेलो हेलो', 'हैलो', 'नमस्कार', 'नमस्ते नमस्ते']) {
      expect(isGreetingOnlyTranscript(text)).toBe(true);
    }
    expect(isGreetingOnlyTranscript('Hello, I can pay Friday')).toBe(false);
  });

  it('does not count a greeting turn as unproductive', () => {
    expect(advanceUnproductiveTurns(2, false, true)).toBe(2);
    expect(advanceUnproductiveTurns(2, false)).toBe(3);
  });

  it('invalidates active speech and clears Plivo audio after sustained barge-in', () => {
    jest.useFakeTimers();
    let generation = 4;
    let aiSpeaking = true;
    const clearAudio = jest.fn();
    const detector = new BargeInDetector(() => {
      generation = invalidateSpeechGeneration(aiSpeaking, generation, clearAudio);
      aiSpeaking = false;
    });

    detector.speechStarted(aiSpeaking);
    jest.advanceTimersByTime(2499);
    expect(generation).toBe(4);
    expect(clearAudio).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(generation).toBe(5);
    expect(aiSpeaking).toBe(false);
    expect(clearAudio).toHaveBeenCalledTimes(1);
  });

  it('ignores only too-short or matching speech echoes while the AI is speaking', () => {
    expect(isEchoLikeOrTooShortTranscript('?', 'Can you pay Friday?')).toBe(true);
    expect(isEchoLikeOrTooShortTranscript('Can you pay Friday', 'Can you pay Friday?')).toBe(true);
    expect(isEchoLikeOrTooShortTranscript('yes', 'Can you pay Friday?')).toBe(false);
    expect(isEchoLikeOrTooShortTranscript('I can pay Friday', 'Can you pay Friday?')).toBe(false);
  });

  it('filters low-confidence and unsupported-language transcripts but keeps short answers', () => {
    expect(isTranscriptAcceptable('', undefined, 'en-IN')).toBe(false);
    expect(isTranscriptAcceptable('background noise', 0.2, 'hi-IN')).toBe(false);
    expect(isTranscriptAcceptable('some English phrase', 0.9, 'fr-FR')).toBe(false);
    expect(isTranscriptAcceptable('yes', 0.9, 'en-IN')).toBe(true);
  });

  it('accepts a clear affirmative for payment-date read-back only', () => {
    expect(isClearAffirmativeConfirmation('yes')).toBe(true);
    expect(isClearAffirmativeConfirmation('होय।')).toBe(true);
    expect(isClearAffirmativeConfirmation('maybe')).toBe(false);
    expect(isClearAffirmativeConfirmation('no')).toBe(false);
  });

  it('starts with the account reminder instead of asking the customer to confirm identity', () => {
    const opening = buildCallOpeningText({
      customerName: 'Bhushan Dhammrakshit',
      businessName: 'Bhaskar Ayurvedic',
      language: 'Marathi',
      pendingAmount: '2000',
      daysOverdue: 4,
    });

    expect(opening).toContain('Bhushan');
    expect(opening).toContain('2000');
    expect(opening).toContain('4 दिवसांपासून');
    expect(opening).toContain('कधीपर्यंत');
    expect(opening).not.toContain('बोलत आहे का?');
  });

  it('splits the Marathi opening into the requested identity and follow-up utterances', () => {
    expect(buildCallOpeningSegments({
      customerName: 'Bhushan Dhammrakshit',
      businessName: 'Bhaskar Ayurvedic',
      language: 'Marathi',
      pendingAmount: '2000',
    })).toEqual({
      identity: 'नमस्कार Bhushanजी, मी Bhaskar Ayurvedic मधून बोलत आहे.',
      followUp: expect.stringContaining('2000'),
    });
  });

  it('computes overdue and allowed-payment dates in the configured time zone', () => {
    expect(buildPaymentCallDateContext(
      '2026-12-12T00:00:00.000Z',
      new Date('2026-12-16T09:00:00.000Z'),
      'Asia/Kolkata',
      30,
    )).toMatchObject({
      dueDate: '2026-12-12',
      daysOverdue: 4,
      latestAllowedDate: '2027-01-11',
      todayDate: '2026-12-16',
    });
  });

  it('ends the conversation when the respondent reports a wrong number', () => {
    expect(isWrongRecipientResponse('This is the wrong number')).toBe(true);
    expect(isWrongRecipientResponse('हा माझा नंबर नाही')).toBe(true);
    expect(isWrongRecipientResponse('I need some more time')).toBe(false);
  });

  it('waits for the matching playback checkpoint before hanging up', async () => {
    const tracker = new PlaybackCheckpointTracker();
    const hangup = jest.fn();
    const played = new Promise<void>((resolve) => {
      tracker.register('closing-reply', () => resolve());
    });
    const closingReply = played.then(() => finishCallAfterSpeech(
      async () => {},
      async () => hangup(),
      jest.fn(),
    ));

    expect(tracker.resolve('another-reply', true)).toBe(false);
    expect(hangup).not.toHaveBeenCalled();
    expect(tracker.resolve('closing-reply', true)).toBe(true);
    await closingReply;
    expect(hangup).toHaveBeenCalledTimes(1);
  });
});

describe('AgentStream startup message buffering', () => {
  it('replays Plivo messages received before the stream handler is ready', () => {
    const plivo = new EventEmitter();
    const received: Array<{ message: string; bufferedMessageCount: number }> = [];
    const activate = createPlivoMessageBuffer(
      plivo,
      (raw, _receivedAt, bufferedMessageCount) => received.push({
        message: raw.toString(),
        bufferedMessageCount,
      }),
      jest.fn(),
    );

    plivo.emit('message', Buffer.from('start'));
    expect(received).toEqual([]);

    expect(activate()).toBe(1);
    expect(received).toEqual([{ message: 'start', bufferedMessageCount: 1 }]);

    plivo.emit('message', Buffer.from('media'));
    expect(received).toEqual([
      { message: 'start', bufferedMessageCount: 1 },
      { message: 'media', bufferedMessageCount: 0 },
    ]);
  });

  it('reports when the bounded startup message buffer fills', () => {
    const plivo = new EventEmitter();
    const onOverflow = jest.fn();
    const activate = createPlivoMessageBuffer(
      plivo,
      jest.fn(),
      onOverflow,
      1,
    );

    plivo.emit('message', Buffer.from('start'));
    plivo.emit('message', Buffer.from('media'));

    expect(onOverflow).toHaveBeenCalledWith(1);
    expect(activate()).toBe(1);
  });
});

describe('Sarvam chat output recovery', () => {
  const originalApiKey = process.env.SARVAM_API_KEY;

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-subscription-key';
  });

  afterEach(() => {
    if (originalApiKey === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = originalApiKey;
    jest.restoreAllMocks();
  });

  function chatResponse(content: string, reasoningContent = ''): Response {
    return new Response(JSON.stringify({
      id: 'sarvam-request-id',
      choices: [{
        finish_reason: 'length',
        message: { content, reasoning_content: reasoningContent },
      }],
    }), {
      status: 200,
      headers: { 'x-request-id': 'sarvam-request-id' },
    });
  }

  it('retries once when content is empty and never uses reasoning as speech', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatResponse('\n', 'private reasoning'))
      .mockResolvedValueOnce(chatResponse(JSON.stringify({
        speech_text: 'I understand. When can you pay?',
        intent: 'PAYMENT_DELAY_REASON',
        payment_date: null,
        payment_reason: 'Needs more time',
        call_status: 'CONVERSATION_COMPLETED',
        next_action: 'wait',
        requires_followup: false,
      })));
    const requestConfigs: Array<{
      model: string;
      max_tokens: number;
      temperature: number;
      response_format: { type: 'json_object' };
    }> = [];

    const result = await generateReply(
      [{ role: 'user', content: 'I need time' }],
      'call-test',
      undefined,
      (config) => requestConfigs.push(config),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestConfigs[0]).toEqual(expect.objectContaining({
      model: process.env.SARVAM_CHAT_MODEL ?? 'sarvam-105b-conversations',
      max_tokens: expect.any(Number),
      temperature: 0.3,
      response_format: { type: 'json_object' },
    }));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(expect.objectContaining({
      messages: [{ role: 'user', content: 'I need time' }],
      model: process.env.SARVAM_CHAT_MODEL ?? 'sarvam-105b-conversations',
      max_tokens: requestConfigs[0].max_tokens,
    }));
    expect(result?.speech_text).toBe('I understand. When can you pay?');
    expect(result?.speech_text).not.toContain('private reasoning');
  });

  it('retries a repeated reply with a direct-answer instruction', async () => {
    const repeatedReply = 'नमस्कार, तुम्ही कधीपर्यंत पैसे भरू शकाल?';
    const modelResponse = (speechText: string) => JSON.stringify({
      speech_text: speechText,
      intent: 'QUESTION',
      next_stage: 'ANSWERING_QUESTION',
      payment_date: null,
      payment_reason: null,
      call_status: 'FOLLOW_UP_REQUIRED',
      next_action: 'continue',
      requires_followup: false,
    });
    const fetchMock = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatResponse(modelResponse(repeatedReply)))
      .mockResolvedValueOnce(chatResponse(modelResponse('मी भास्कर आयुर्वेदिकमधून बोलत आहे.')));
    const attempts: Array<{ requestMessages: Array<{ role: string; content: string }> }> = [];

    const result = await generateReply([
      { role: 'system', content: 'System prompt' },
      { role: 'assistant', content: repeatedReply },
      { role: 'user', content: 'कोण बोलतंय?' },
    ], 'call-test', (telemetry) => attempts.push(telemetry));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryMessages = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).messages;
    expect(retryMessages[1]).toMatchObject({
      role: 'system',
      content: expect.stringContaining('Answer the customer’s latest message directly'),
    });
    expect(retryMessages[3]).toEqual({ role: 'user', content: 'कोण बोलतंय?' });
    expect(attempts[1].requestMessages).toEqual(retryMessages);
    expect(result?.speech_text).toBe('मी भास्कर आयुर्वेदिकमधून बोलत आहे.');
  });

  it('returns a clarification fallback after both attempts have empty content', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatResponse('\n'))
      .mockResolvedValueOnce(chatResponse(''));

    const result = await generateReply(
      [{ role: 'user', content: 'I need time' }],
      'call-test',
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toBeNull();
    expect(fallbackStructuredResponse({ language: 'English' }).speech_text)
      .toBe("I couldn't hear you clearly, could you say that again?");
  });
});

describe('Payment promise parsing and turn limits', () => {
  it('does not save a likely-background payment date until the customer confirms it', () => {
    const commitment: StructuredAiResponse = {
      speech_text: 'Thank you, goodbye.',
      intent: 'PAYMENT_COMMITMENT',
      next_stage: 'PAYMENT_COMMITMENT_RECEIVED',
      payment_date: '2026-12-20',
      payment_reason: null,
      call_status: 'PAYMENT_COMMITTED',
      next_action: 'end_call',
      requires_followup: false,
    };
    const readback = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'I will pay December 20',
      commitment,
      callDate,
      'UTC',
      60,
      null,
      null,
      null,
      {
        requirePaymentDateConfirmation: true,
        paymentDateConfirmationSpeech: (date) => `You will pay by ${date}, correct?`,
      },
    );

    expect(readback).toMatchObject({
      stage: 'COLLECTING_PAYMENT_DATE',
      promisedPaymentDate: null,
      completed: false,
      confirmationRequiredDate: '2026-12-20',
      response: {
        speech_text: 'You will pay by 2026-12-20, correct?',
        payment_date: null,
        next_action: 'wait',
      },
    });

    const unconfirmed = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'no',
      commitment,
      callDate,
      'UTC',
      60,
      null,
      null,
      null,
      {
        pendingPaymentDate: '2026-12-20',
        confirmPendingPaymentDate: false,
        paymentDateRetrySpeech: 'Please tell me the correct date.',
      },
    );
    expect(unconfirmed.promisedPaymentDate).toBeNull();
    expect(unconfirmed.stage).toBe('COLLECTING_PAYMENT_DATE');

    const confirmed = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'yes',
      commitment,
      callDate,
      'UTC',
      60,
      null,
      null,
      null,
      {
        pendingPaymentDate: '2026-12-20',
        confirmPendingPaymentDate: true,
      },
    );
    expect(confirmed.promisedPaymentDate).toBe('2026-12-20');
    expect(confirmed.completed).toBe(true);
  });

  it('keeps shadow-mode prompts and payment replies unchanged without an audio hint', () => {
    const context = {
      businessName: 'Example',
      customerData: {},
      knowledgeBase: '',
      language: 'Marathi',
      currentDate: '2026-12-16',
      paymentExtensionLimit: 60,
      flowStage: 'COLLECTING_PAYMENT_DATE' as const,
    };
    expect(buildSystemPrompt(context)).not.toContain('audio_level_hint');
    expect(buildSystemPrompt({ ...context, audioLevelHint: 'likely_background' }))
      .toContain("audio_level_hint=likely_background means the speech was much quieter than the customer's usual voice");

    const response: StructuredAiResponse = {
      speech_text: 'Thank you, goodbye.',
      intent: 'PAYMENT_COMMITMENT',
      payment_date: '2026-12-20',
      payment_reason: null,
      call_status: 'PAYMENT_COMMITTED',
      next_action: 'end_call',
      requires_followup: false,
    };
    const shadowResult = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'I will pay December 20',
      response,
      callDate,
      'UTC',
      60,
      null,
    );
    expect(shadowResult.promisedPaymentDate).toBe('2026-12-20');
  });

  it('records a range such as 4-5 months using the latest promised month', () => {
    expect(resolvePaymentDate('I can pay in 4-5 months', callDate, 'UTC', 30)).toEqual({
      date: '2027-05-16',
      ambiguous: false,
      inPast: false,
      exceedsLimit: true,
    });
  });

  it('recognizes next month and treats inability to pay as a reason, not a date', () => {
    expect(resolvePaymentDate('next month', callDate, 'UTC', 60).date).toBe('2027-01-16');
    expect(resolvePaymentDate("can't pay now", callDate, 'UTC', 60).date).toBeNull();

    const refusal: StructuredAiResponse = {
      speech_text: 'I understand. When might payment be possible?',
      intent: 'PAYMENT_REFUSAL',
      payment_date: null,
      payment_reason: null,
      call_status: 'CUSTOMER_REFUSED',
      next_action: 'wait',
      requires_followup: false,
    };
    expect(applyConversationTurn(
      'PAYMENT_REMINDER',
      "I can't pay now",
      refusal,
      callDate,
      'UTC',
      60,
      null,
    ).stage).toBe('COLLECTING_REASON');
  });

  it('ends after three unproductive turns and resets after a productive answer', () => {
    let turns = 0;
    turns = advanceUnproductiveTurns(turns, false);
    turns = advanceUnproductiveTurns(turns, false);
    expect(advanceUnproductiveTurns(turns, false)).toBe(MAX_UNPRODUCTIVE_TURNS);
    expect(advanceUnproductiveTurns(turns, true)).toBe(0);
  });

  it('ignores short interruptions and accepts speech at or above 2.5 seconds', () => {
    const tracker = new InterruptedSpeechTracker();
    tracker.onSpeechStarted(true);
    expect(tracker.shouldDeferTranscript()).toBe(true);
    expect(tracker.onSpeechEnded(2499)).toBe(true);
    expect(tracker.shouldIgnoreTranscript()).toBe(true);
    expect(tracker.shouldDeferTranscript()).toBe(false);

    tracker.onSpeechStarted(false);
    expect(tracker.shouldIgnoreTranscript()).toBe(false);

    tracker.onSpeechStarted(true);
    expect(tracker.onSpeechEnded(2500)).toBe(false);
    expect(tracker.shouldIgnoreTranscript()).toBe(false);
  });

  it('reminds once after silence, ends after the next silence, and resets after speech', () => {
    const tracker = new SilenceRetryTracker();

    expect(tracker.onSilence()).toBe('remind');
    expect(tracker.onSilence()).toBe('end');

    tracker.onSpeech();
    expect(tracker.onSilence()).toBe('remind');
  });
});

describe('Call completion ordering', () => {
  it('waits for goodbye playback, requests provider hangup, then closes sockets', async () => {
    const order: string[] = [];
    await finishCallAfterSpeech(
      async () => { order.push('goodbye-played'); },
      async () => { order.push('plivo-hangup'); },
      () => { order.push('sockets-closed'); },
    );

    expect(order).toEqual(['goodbye-played', 'plivo-hangup', 'sockets-closed']);
  });
});
