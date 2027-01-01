import {
  applyConversationTurn,
  buildSystemPrompt,
  parseStructuredAiResponse,
  parseStructuredAiResponseWithDiagnostics,
  resolvePaymentDate,
  StructuredAiResponse,
} from '@ai-calling/payment-workflow';

const callDate = new Date('2026-12-11T10:00:00.000Z');
const timeZone = 'Asia/Kolkata';

function response(
  intent: StructuredAiResponse['intent'],
  overrides: Partial<StructuredAiResponse> = {},
): StructuredAiResponse {
  return {
    speech_text: 'ठीक आहे.',
    intent,
    payment_date: null,
    payment_reason: null,
    call_status: 'CONVERSATION_COMPLETED',
    next_action: 'wait',
    requires_followup: false,
    ...overrides,
  };
}

describe('payment reminder conversation workflow', () => {
  it('uses the Marathi voice-call prompt with live call data and enum values', () => {
    const prompt = buildSystemPrompt({
      businessName: 'Example',
      businessNameSpoken: 'उदाहरण',
      customerNameMarathi: 'भूषण',
      dueDate: '2026-12-12',
      daysOverdue: 4,
      paymentDescription: 'Ayurvedic medicine package',
      businessContact: null,
      todayDate: '2026-12-16',
      todayWeekday: 'बुधवार',
      latestAllowedDate: '2027-01-11',
      previousIntent: 'ACKNOWLEDGEMENT',
      customerData: {
        contractNumber: 'CTR-001',
        purchaseDescription: 'Ayurvedic medicine package',
        previousOutcome: {
          type: 'CALLBACK_REQUESTED',
          outcome: 'callback requested',
          summary: 'Customer asked for a callback.',
        },
        previousPaymentCommitment: {
          amount: '5000',
          promisedAt: '2026-12-20',
          status: 'PENDING',
        },
        followUp: {
          reason: 'Customer requested a callback.',
          dueAt: '2026-12-18',
          status: 'PENDING',
        },
        customerRequestedCallback: true,
        paymentClaimedPaid: false,
      },
      knowledgeBase: '',
      language: 'Marathi',
      currentDate: '2026-12-16',
      paymentExtensionLimit: 30,
      flowStage: 'PAYMENT_REMINDER',
    });

    expect(prompt).toContain('Reply only in Marathi.');
    expect(prompt).toContain('business_name_spoken: "उदाहरण"');
    expect(prompt).toContain('customer_first_name: "भूषण"');
    expect(prompt).toContain('contract_number: "CTR-001"');
    expect(prompt).toContain('purchase_description: "Ayurvedic medicine package"');
    expect(prompt).toContain('Divya (दिव्या)');
    expect(prompt).toContain('days_overdue: 4');
    expect(prompt).toContain('previous_outcome:');
    expect(prompt).toContain('CALLBACK_REQUESTED');
    expect(prompt).toContain('previous_payment_commitment:');
    expect(prompt).toContain('follow_up:');
    expect(prompt).toContain('customer_requested_callback: true');
    expect(prompt).toContain('payment_claimed_paid: false');
    expect(prompt).toContain('latest_allowed_payment_date: "2027-01-11"');
    expect(prompt).toContain('current_stage: "PAYMENT_REMINDER"');
    expect(prompt).toContain('previous_intent: "ACKNOWLEDGEMENT"');
    expect(prompt).toContain('next_stage is one of: GREETING, WAITING_FOR_CUSTOMER, PAYMENT_REMINDER');
    expect(prompt).toContain('Never use telephony statuses such as IN_PROGRESS for call_status.');
    expect(prompt).toContain('If previous_intent is PAYMENT_REFUSAL, record CUSTOMER_REFUSED and close.');
    expect(prompt).not.toContain('Required response language: "Marathi"');
  });

  it('stores a specific payment date as a commitment', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'I will pay on 15th December',
      response('PAYMENT_COMMITMENT'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.promisedPaymentDate).toBe('2026-12-15');
    expect(result.response.call_status).toBe('PAYMENT_COMMITTED');
    expect(result.completed).toBe(true);
  });

  it('resolves tomorrow using the call timezone', () => {
    expect(resolvePaymentDate('tomorrow', callDate, timeZone, 30).date).toBe('2026-12-12');
  });

  it('resolves a Marathi/Hindi date with Devanagari digits', () => {
    expect(resolvePaymentDate('१५ दिसंबर', callDate, timeZone, 30).date).toBe('2026-12-15');
  });

  it('resolves a bare Marathi day in the current month', () => {
    expect(resolvePaymentDate('१२ तारखेपर्यंत', callDate, timeZone, 30).date).toBe('2026-12-12');
  });

  it('commits to a valid date even when the model labels the response as unclear', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      '१२ डिसेंबर',
      response('UNCLEAR_RESPONSE'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.promisedPaymentDate).toBe('2026-12-12');
    expect(result.response.call_status).toBe('PAYMENT_COMMITTED');
    expect(result.completed).toBe(true);
  });

  it('uses the next stage selected by the LLM', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'I need to explain my situation.',
      response('PAYMENT_DELAY_REASON', {
        next_stage: 'COLLECTING_PAYMENT_DATE',
        payment_reason: 'My income has been delayed.',
      }),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('COLLECTING_PAYMENT_DATE');
    expect(result.paymentReason).toBe('My income has been delayed.');
  });

  it('resolves day after tomorrow', () => {
    expect(resolvePaymentDate('day after tomorrow', callDate, timeZone, 30).date).toBe('2026-12-13');
  });

  it.each([
    ['Sunday', '2026-12-13'],
    ['Monday', '2026-12-14'],
  ])('resolves %s as the next occurrence', (text, expected) => {
    expect(resolvePaymentDate(text, callDate, timeZone, 30).date).toBe(expected);
  });

  it('collects a reason before asking for and storing a date', () => {
    const reasonResult = applyConversationTurn(
      'PAYMENT_REMINDER',
      'My salary has not arrived.',
      response('PAYMENT_DELAY_REASON', { payment_reason: 'Salary has not arrived.' }),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(reasonResult.stage).toBe('COLLECTING_PAYMENT_DATE');
    expect(reasonResult.paymentReason).toBe('Salary has not arrived.');

    const dateResult = applyConversationTurn(
      reasonResult.stage,
      'I can pay on December 20.',
      response('PAYMENT_COMMITMENT'),
      callDate,
      timeZone,
      30,
      reasonResult.paymentReason,
    );
    expect(dateResult.promisedPaymentDate).toBe('2026-12-20');
    expect(dateResult.response.call_status).toBe('PAYMENT_COMMITTED');
  });

  it('asks for a reason when the customer refuses', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'I will not pay.',
      response('PAYMENT_REFUSAL'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.stage).toBe('COLLECTING_REASON');
    expect(result.response.call_status).toBe('CUSTOMER_REFUSED');
  });

  it('records a payment claim and requires follow-up', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'I already paid.',
      response('PAYMENT_ALREADY_COMPLETED'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.response.call_status).toBe('PAYMENT_CLAIMED_PAID');
    expect(result.paymentClaimedPaid).toBe(true);
    expect(result.requiresFollowup).toBe(true);
  });

  it('returns to the payment reminder after answering a payment question', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'Why do I owe this money?',
      response('QUESTION', {
        speech_text: 'मी कंपनीकडून माहिती तपासून तुम्हाला पुन्हा संपर्क करेन.',
        requires_followup: true,
      }),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.stage).toBe('PAYMENT_REMINDER');
    expect(result.requiresFollowup).toBe(true);
  });

  it('marks unavailable business contact information for follow-up', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'What is your phone number?',
      response('QUESTION', { requires_followup: true }),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.requiresFollowup).toBe(true);
    expect(result.followUpReason).toContain('contact');
  });

  it('moves from greeting to the initial response window', () => {
    const result = applyConversationTurn(
      'GREETING',
      '',
      response('GREETING'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.stage).toBe('WAITING_FOR_CUSTOMER');
    expect(result.response.next_action).toBe('wait');
  });

  it('uses the latest customer response after an interruption', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'I can pay tomorrow.',
      response('PAYMENT_COMMITMENT'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.promisedPaymentDate).toBe('2026-12-12');
    expect(result.response.call_status).toBe('PAYMENT_COMMITTED');
  });

  it('does not assume an unclear payment date', () => {
    const result = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'Maybe sometime later.',
      response('UNCLEAR_RESPONSE'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.promisedPaymentDate).toBeNull();
    expect(result.completed).toBe(false);
  });

  it('routes a commitment beyond the extension limit to review', () => {
    const result = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'I can pay on January 20.',
      response('PAYMENT_COMMITMENT'),
      callDate,
      timeZone,
      30,
      'Financial difficulties',
    );
    expect(result.response.call_status).toBe('REQUIRES_REVIEW');
    expect(result.requiresFollowup).toBe(true);
    expect(result.completed).toBe(true);
  });

  it('uses the latest allowed date derived from the due date when provided', () => {
    const result = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'I can pay on January 20.',
      response('PAYMENT_COMMITMENT'),
      callDate,
      timeZone,
      60,
      null,
      '2027-01-11',
    );
    expect(result.response.call_status).toBe('REQUIRES_REVIEW');
    expect(result.promisedPaymentDate).toBe('2027-01-20');
  });

  it('ends with CUSTOMER_REFUSED after a repeated refusal', () => {
    const result = applyConversationTurn(
      'COLLECTING_REASON',
      'I still will not pay.',
      response('PAYMENT_REFUSAL'),
      callDate,
      timeZone,
      30,
      null,
      null,
      'PAYMENT_REFUSAL',
    );
    expect(result.stage).toBe('COMPLETED');
    expect(result.response.call_status).toBe('CUSTOMER_REFUSED');
    expect(result.completed).toBe(true);
  });

  it('rejects invalid structured model output without exposing JSON', () => {
    expect(parseStructuredAiResponse('{"speech_text":')).toBeNull();
  });

  it('preserves usable speech and normalizes invalid metadata', () => {
    const parsed = parseStructuredAiResponseWithDiagnostics(JSON.stringify({
      speech_text: 'नमस्कार भूसणजी, मी भास्कर आयुर्वेदिकमधून बोलत आहे.',
      intent: null,
      next_stage: 'STAGE_2',
      payment_date: null,
      payment_reason: null,
      call_status: 'IN_PROGRESS',
      next_action: 'wait',
      requires_followup: false,
    }));

    expect(parsed?.response).toMatchObject({
      speech_text: 'नमस्कार भूसणजी, मी भास्कर आयुर्वेदिकमधून बोलत आहे.',
      intent: 'OTHER',
      call_status: 'CONVERSATION_COMPLETED',
      next_action: 'wait',
    });
    expect(parsed?.response.next_stage).toBeUndefined();
    expect(parsed?.normalizedFields).toEqual(['intent', 'next_stage', 'call_status']);
  });

  it('keeps a valid intent when the model confuses workflow and telephony statuses', () => {
    const parsed = parseStructuredAiResponseWithDiagnostics(JSON.stringify({
      speech_text: 'ठीक आहे.',
      intent: 'ACKNOWLEDGEMENT',
      next_stage: 'STAGE 2',
      payment_date: null,
      payment_reason: null,
      call_status: 'IN_PROGRESS',
      next_action: 'wait',
      requires_followup: false,
    }));

    expect(parsed?.response).toMatchObject({
      speech_text: 'ठीक आहे.',
      intent: 'ACKNOWLEDGEMENT',
      call_status: 'CONVERSATION_COMPLETED',
    });
    expect(parsed?.normalizedFields).toEqual(['next_stage', 'call_status']);
  });

  it('normalizes an unknown intent without discarding valid spoken content', () => {
    expect(parseStructuredAiResponse(JSON.stringify({
      speech_text: 'ठीक आहे.',
      intent: 'UNKNOWN',
      payment_date: null,
      payment_reason: null,
      call_status: 'CONVERSATION_COMPLETED',
      next_action: 'wait',
      requires_followup: false,
    }))).toMatchObject({
      speech_text: 'ठीक आहे.',
      intent: 'OTHER',
    });
  });

  it('handles a customer disconnect as a separate call outcome', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      '',
      response('NO_RESPONSE'),
      callDate,
      timeZone,
      30,
      null,
    );
    expect(result.stage).toBe('PAYMENT_REMINDER');
    expect(result.completed).toBe(false);
  });

  it('moves from greeting silence to the payment reminder without completing the call', () => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      'No customer response was captured.',
      response('NO_RESPONSE'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('PAYMENT_REMINDER');
    expect(result.response.next_action).toBe('wait');
    expect(result.completed).toBe(false);
  });

  it('rejects impossible calendar dates instead of normalizing them', () => {
    const result = resolvePaymentDate('February 31', callDate, timeZone, 30);

    expect(result.date).toBeNull();
    expect(result.ambiguous).toBe(false);
  });

  it('moves from waiting to the reminder when the customer is ready to listen', () => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      'I’m here, please go ahead.',
      response('ACKNOWLEDGEMENT'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('PAYMENT_REMINDER');
    expect(result.completed).toBe(false);
  });

  it.each([
    ['Marathi', 'मी ऐकतो आहे, पुढे सांगा.', 'ACKNOWLEDGEMENT'],
    ['Hindi', 'हाँ, बताइए।', 'ACKNOWLEDGEMENT'],
  ] as const)('recognizes a natural %s readiness response from the model', (_language, text, intent) => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      text,
      response(intent),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('PAYMENT_REMINDER');
  });

  it('does not treat a short response as acknowledgement without semantic intent', () => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      'Okay.',
      response('UNCLEAR_RESPONSE'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('WAITING_FOR_CUSTOMER');
    expect(result.completed).toBe(false);
  });

  it('processes a payment discussion directly from the waiting stage', () => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      'I have already settled the amount.',
      response('PAYMENT_ALREADY_COMPLETED'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('PAYMENT_ALREADY_COMPLETED');
    expect(result.response.call_status).toBe('PAYMENT_CLAIMED_PAID');
    expect(result.completed).toBe(true);
  });

  it('answers a natural mixed-language question and resumes the reminder stage', () => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      'हा payment किती बाकी आहे आणि why?',
      response('QUESTION', {
        speech_text: 'तुमचे १२५०० रुपये बाकी आहेत.',
      }),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('PAYMENT_REMINDER');
    expect(result.response.intent).toBe('QUESTION');
    expect(result.completed).toBe(false);
  });

  it('uses the semantic delay reason instead of phrase matching', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'The amount coming into my account has been held up this month.',
      response('PAYMENT_DELAY_REASON', {
        payment_reason: 'The monthly amount has been delayed.',
      }),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('COLLECTING_PAYMENT_DATE');
    expect(result.paymentReason).toBe('The monthly amount has been delayed.');
  });

  it('schedules follow-up only for an explicit callback request', () => {
    const result = applyConversationTurn(
      'PAYMENT_REMINDER',
      'Could someone call me back after lunch?',
      response('CALLBACK_REQUEST'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('FOLLOW_UP_REQUIRED');
    expect(result.response.call_status).toBe('FOLLOW_UP_REQUIRED');
    expect(result.requiresFollowup).toBe(true);
    expect(result.completed).toBe(true);
  });

  it('keeps unrelated responses in the current stage', () => {
    const result = applyConversationTurn(
      'COLLECTING_PAYMENT_DATE',
      'I am in a meeting right now.',
      response('OTHER'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('COLLECTING_PAYMENT_DATE');
    expect(result.completed).toBe(false);
  });

  it('continues to the payment reminder after an unrelated response in the waiting stage', () => {
    const result = applyConversationTurn(
      'WAITING_FOR_CUSTOMER',
      'I am busy right now.',
      response('OTHER'),
      callDate,
      timeZone,
      30,
      null,
    );

    expect(result.stage).toBe('PAYMENT_REMINDER');
    expect(result.completed).toBe(false);
  });
});
