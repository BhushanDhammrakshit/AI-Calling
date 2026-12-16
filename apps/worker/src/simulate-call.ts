import {
  applyConversationTurn,
  StructuredAiResponse,
} from '@ai-calling/payment-workflow';
import {
  classifyIdentityResponse,
  isTranscriptAcceptable,
  mergeTranscriptFragments,
} from './voice-dialogue';

const callDate = new Date('2026-12-16T12:00:00.000Z');
const responses = new Set<string>();
let stage: Parameters<typeof applyConversationTurn>[0] = 'GREETING';
let paymentReason: string | null = null;
let identityVerified = false;

function speak(text: string): void {
  if (responses.has(text)) throw new Error(`Repeated AI reply in simulation: ${text}`);
  responses.add(text);
  console.log(`AI: ${text}`);
}

function mergedUtterance(fragments: string[], confidence: number, language: string): string | null {
  const text = fragments.reduce(mergeTranscriptFragments, '');
  if (!isTranscriptAcceptable(text, confidence, language)) {
    console.log(`Filtered noisy transcript: ${text}`);
    return null;
  }
  console.log(`Customer: ${text}`);
  return text;
}

const noisyText = mergedUtterance(
  ['TV news background'],
  0.18,
  'hi-IN',
);
if (noisyText) throw new Error('Low-confidence background audio was not filtered');

const identity = mergedUtterance(['yes'], 0.96, 'en-IN');
if (!identity || classifyIdentityResponse(identity) !== 'affirmative') {
  throw new Error('Simulation did not confirm the intended customer');
}
identityVerified = true;
stage = 'PAYMENT_REMINDER';
speak('Your pending balance is 2000 rupees. When do you expect to pay?');

const reason = mergedUtterance(
  ['I have problems at home', 'I have problems at home, I need time'],
  0.91,
  'en-IN',
);
if (!identityVerified || !reason) throw new Error('Expected a clear customer response');
const reasonResponse: StructuredAiResponse = {
  speech_text: 'I understand. When might payment be possible?',
  intent: 'PAYMENT_DELAY_REASON',
  payment_date: null,
  payment_reason: reason,
  call_status: 'CONVERSATION_COMPLETED',
  next_action: 'wait',
  requires_followup: false,
};
const reasonResult = applyConversationTurn(
  stage,
  reason,
  reasonResponse,
  callDate,
  'Asia/Kolkata',
  30,
  paymentReason,
);
stage = reasonResult.stage;
paymentReason = reasonResult.paymentReason;
speak(reasonResult.response.speech_text);

const promise = mergedUtterance(['4-5', 'months'], 0.88, 'en-IN');
if (!promise) throw new Error('Expected a valid relative payment promise');
const promiseResponse: StructuredAiResponse = {
  speech_text: 'I have noted that payment timing.',
  intent: 'PAYMENT_COMMITMENT',
  payment_date: null,
  payment_reason: null,
  call_status: 'CONVERSATION_COMPLETED',
  next_action: 'end_call',
  requires_followup: false,
};
const promiseResult = applyConversationTurn(
  stage,
  promise,
  promiseResponse,
  callDate,
  'Asia/Kolkata',
  30,
  paymentReason,
);
speak(promiseResult.response.speech_text);

console.log(`Simulation complete: ${responses.size} distinct AI replies; promise=${promiseResult.promisedPaymentDate ?? 'none'}.`);
