import { createHmac, timingSafeEqual } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { performance } from 'node:perf_hooks';
import path from 'path';
import { CallAiTurnSource, CallOutcome, CallStatus, PrismaClient } from '@prisma/client';
import IORedis from 'ioredis';
import { SarvamAIClient, type SarvamAI } from 'sarvamai';
import { RawData, WebSocket, WebSocketServer } from 'ws';
import {
  applyConversationTurn,
  buildSystemPrompt,
  ConversationStage,
  CustomerIntent,
  parseStructuredAiResponseWithDiagnostics,
  PaymentOutcome,
  StructuredAiResponse,
} from '@ai-calling/payment-workflow';
import {
  AudioLevelClass,
  CallLevelTracker,
  classifyLevel,
  frameDb,
} from './audio-level';
import type { AgentCallContext } from './call-worker';
import { finalizeCallOutcome } from './call-outcomes';
import {
  advanceUnproductiveTurns,
  BargeInDetector,
  buildCallOpeningSegments,
  buildPaymentCallDateContext,
  finishCallAfterSpeech,
  GREETING_RESPONSE_PAUSE_MS,
  InitialGreetingTranscriptGate,
  isClearAffirmativeConfirmation,
  invalidateSpeechGeneration,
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
} from './voice-dialogue';

interface PlivoEvent {
  event?: string;
  start?: { streamId?: string };
  media?: { payload?: string };
  name?: string;
}

interface TranscriptLevelSignal {
  levelDb: number | null;
  snrDb: number | null;
  relativeDb: number | null;
  levelClass: AudioLevelClass;
  noiseFloorDb: number;
}

function roundedDb(value: number | null | undefined): number | null {
  return value === null || value === undefined ? null : Math.round(value * 10) / 10;
}

function redactPhoneNumbers(text: string): string {
  return text.replace(/(?<!\d)(?:\+?\d[\s().-]*){10,15}(?!\d)/g, '[redacted]');
}

function paymentDateReadback(language: string, date: string): string {
  const locale: Record<string, string> = {
    English: 'en-IN',
    Hindi: 'hi-IN',
    Marathi: 'mr-IN',
    Gujarati: 'gu-IN',
    Tamil: 'ta-IN',
    Telugu: 'te-IN',
    Kannada: 'kn-IN',
    Bengali: 'bn-IN',
  };
  const spokenDate = new Intl.DateTimeFormat(locale[language] ?? 'en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00.000Z`));
  const prompts: Record<string, string> = {
    English: `You will pay by ${spokenDate}, correct?`,
    Hindi: `आप ${spokenDate} तक भुगतान करेंगे, सही?`,
    Marathi: `तुम्ही ${spokenDate}पर्यंत भरणार, बरोबर?`,
    Gujarati: `તમે ${spokenDate} સુધી ચૂકવશો, બરાબર?`,
    Tamil: `நீங்கள் ${spokenDate}-க்குள் செலுத்துவீர்கள், சரிதானே?`,
    Telugu: `మీరు ${spokenDate}లోపు చెల్లిస్తారు, కదా?`,
    Kannada: `ನೀವು ${spokenDate}ರೊಳಗೆ ಪಾವತಿಸುತ್ತೀರಿ, ಸರಿಯೇ?`,
    Bengali: `আপনি ${spokenDate}-এর মধ্যে দেবেন, ঠিক?`,
  };
  return prompts[language] ?? prompts.English;
}

function noisyLinePrompt(language: string): string {
  const prompts: Record<string, string> = {
    English: 'The line is noisy. Could you move somewhere quieter, please?',
    Hindi: 'लाइन पर शोर है। कृपया किसी शांत जगह पर जाकर बात करें।',
    Marathi: 'लाइनवर आवाज आहे. कृपया शांत ठिकाणी जाऊन बोला.',
    Gujarati: 'લાઇન પર અવાજ છે. કૃપા કરીને શાંત જગ્યાએ જઈને વાત કરો.',
    Tamil: 'அழைப்பில் சத்தம் கேட்கிறது. அமைதியான இடத்திற்குச் சென்று பேச முடியுமா?',
    Telugu: 'లైన్‌లో శబ్దం ఉంది. దయచేసి నిశ్శబ్దమైన చోటుకు వెళ్లి మాట్లాడండి.',
    Kannada: 'ಲೈನ್‌ನಲ್ಲಿ ಶಬ್ದವಿದೆ. ದಯವಿಟ್ಟು ಶಾಂತವಾದ ಸ್ಥಳಕ್ಕೆ ಹೋಗಿ ಮಾತನಾಡಿ.',
    Bengali: 'লাইনে অনেক শব্দ হচ্ছে। দয়া করে শান্ত জায়গায় গিয়ে কথা বলুন।',
  };
  return prompts[language] ?? prompts.English;
}

function paymentDateRetryPrompt(language: string): string {
  const prompts: Record<string, string> = {
    English: 'I have not recorded that date. Please tell me the correct payment date.',
    Hindi: 'मैंने वह तारीख दर्ज नहीं की है। कृपया सही भुगतान तारीख बताएं।',
    Marathi: 'मी ती तारीख नोंदवलेली नाही. कृपया योग्य तारीख सांगा.',
    Gujarati: 'મેં તે તારીખ નોંધેલી નથી. કૃપા કરીને સાચી ચુકવણીની તારીખ જણાવો.',
    Tamil: 'அந்த தேதியை நான் பதிவு செய்யவில்லை. சரியான கட்டண தேதியைச் சொல்லுங்கள்.',
    Telugu: 'ఆ తేదీని నమోదు చేయలేదు. దయచేసి సరైన చెల్లింపు తేదీని చెప్పండి.',
    Kannada: 'ಆ ದಿನಾಂಕವನ್ನು ದಾಖಲಿಸಿಲ್ಲ. ದಯವಿಟ್ಟು ಸರಿಯಾದ ಪಾವತಿ ದಿನಾಂಕವನ್ನು ತಿಳಿಸಿ.',
    Bengali: 'আমি সেই তারিখটি নথিভুক্ত করিনি। অনুগ্রহ করে সঠিক তারিখটি বলুন।',
  };
  return prompts[language] ?? prompts.English;
}

interface PlivoMessageSource {
  on(event: 'message', listener: (raw: RawData) => void): unknown;
}

export function createPlivoMessageBuffer(
  plivo: PlivoMessageSource,
  handler: (raw: RawData, receivedAt: number, bufferedMessageCount: number) => void,
  onOverflow: (bufferedMessages: number) => void,
  maxMessages = 256,
): () => number {
  const messages: Array<{ raw: RawData; receivedAt: number }> = [];
  let ready = false;
  let overflowed = false;

  plivo.on('message', (raw) => {
    if (ready) {
      handler(raw, performance.now(), 0);
      return;
    }
    if (overflowed) return;
    if (messages.length >= maxMessages) {
      overflowed = true;
      onOverflow(messages.length);
      return;
    }
    messages.push({ raw, receivedAt: performance.now() });
  });

  return () => {
    if (ready) return 0;
    ready = true;
    const bufferedMessages = messages.splice(0);
    for (const message of bufferedMessages) {
      handler(message.raw, message.receivedAt, bufferedMessages.length);
    }
    return bufferedMessages.length;
  };
}

interface SarvamTtsEvent {
  type?: string;
  data?: {
    audio?: string;
    event_type?: string;
    message?: string;
  };
}

interface SarvamTtsSocket {
  readyState: number;
  send(data: string, callback?: (error?: Error) => void): void;
  ping(data?: unknown, mask?: boolean, callback?: (error?: Error) => void): void;
  close(): void;
  terminate(): void;
  on(event: 'open', listener: () => void): this;
  on(event: 'message', listener: (raw: RawData) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'unexpected-response', listener: (request: ClientRequest, response: IncomingMessage) => void): this;
  on(event: 'close', listener: (code: number, reason: Buffer) => void): this;
}

type SarvamTtsSocketFactory = (url: URL, apiKey: string) => SarvamTtsSocket;

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

type SpeechAudioProducer = (
  text: string,
  language: string,
  onAudio: (audio: Buffer, final: boolean) => Promise<void>,
) => Promise<void>;

interface ChatRequestConfig {
  model: string;
  max_tokens: number;
  temperature: number;
  response_format: { type: 'json_object' };
}

interface LlmAttemptTelemetry {
  requestId: string | null;
  finishReason: string | null;
  rawContentLength: number;
  content: string;
  normalizedFields: string[];
  fallbackUsed: boolean;
  requestMessages: ChatMessage[];
}

interface CallAiTurnAudit {
  source: CallAiTurnSource;
  dialogueStage: string;
  customerInput: string | null;
  promptContext?: Parameters<typeof buildSystemPrompt>[0];
  systemPrompt?: string;
  requestMessages?: ChatMessage[];
  requestConfig?: ChatRequestConfig;
  modelAttempts?: LlmAttemptTelemetry[];
  structuredResponse?: StructuredAiResponse | null;
  modelName?: string;
  generationError?: string;
  fallbackUsed?: boolean;
}

interface NormalizedSarvamEvent {
  type?: string;
  data?: {
    transcript?: string;
    confidence?: number;
    language_code?: string;
    signal_type?: string;
    code?: string;
    error?: string;
  };
}

interface SarvamConnection {
  readonly readyState: number;
  onOpen(handler: () => void): void;
  onMessage(handler: (event: NormalizedSarvamEvent) => void): void;
  onError(handler: (error: Error) => void): void;
  onClose(handler: (code: number, reason: string) => void): void;
  transcribe(wavAudio: string, pcmAudio: string): void;
  flush(): void;
  close(): void;
}

interface EmittableSarvamConnection extends SarvamConnection {
  emitOpen(): void;
  emitMessage(event: NormalizedSarvamEvent): void;
  emitError(error: Error): void;
  emitClose(code: number, reason: string): void;
}

function createSarvamConnection(
  getReadyState: () => number,
  transcribe: (wavAudio: string, pcmAudio: string) => void,
  flush: () => void,
  close: () => void,
): EmittableSarvamConnection {
  let openHandler = () => {};
  let messageHandler = (_event: NormalizedSarvamEvent) => {};
  let errorHandler = (_error: Error) => {};
  let closeHandler = (_code: number, _reason: string) => {};
  return {
    get readyState() {
      return getReadyState();
    },
    onOpen(handler) {
      openHandler = handler;
    },
    onMessage(handler) {
      messageHandler = handler;
    },
    onError(handler) {
      errorHandler = handler;
    },
    onClose(handler) {
      closeHandler = handler;
    },
    transcribe,
    flush,
    close,
    emitOpen: () => openHandler(),
    emitMessage: (event) => messageHandler(event),
    emitError: (error) => errorHandler(error),
    emitClose: (code, reason) => closeHandler(code, reason),
  };
}

async function waitForSarvamSocketOpen(
  waitForOpen: () => Promise<unknown>,
  close: () => void,
): Promise<void> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      waitForOpen(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Sarvam STT WebSocket connection timed out')),
          10_000,
        );
      }),
    ]);
  } catch (error) {
    close();
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function buildModelMessages(
  systemPrompt: string,
  conversationMessages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
  currentCustomerText: string,
): ChatMessage[] {
  const history = conversationMessages.slice(0, -1).slice(-12);
  return [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: currentCustomerText || 'Begin the call now.' },
  ];
}

const languageCodes: Record<string, 'hi-IN' | 'mr-IN' | 'en-IN' | 'gu-IN' | 'ta-IN' | 'te-IN' | 'kn-IN' | 'bn-IN'> = {
  Hindi: 'hi-IN',
  Marathi: 'mr-IN',
  English: 'en-IN',
  Gujarati: 'gu-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
  Kannada: 'kn-IN',
  Bengali: 'bn-IN',
};

function configuredSttLanguage(
  tenantLanguageCode: string | undefined,
  mode: 'realtime' | 'legacy',
): SarvamAI.SpeechToTextStreamingLanguageCode | SarvamAI.SpeechToTextRealtimeStreamingLanguageCode {
  const configured = process.env.SARVAM_STT_LANGUAGE_CODE?.trim();
  const language = tenantLanguageCode ?? configured ?? 'auto';
  if (language.toLowerCase() === 'auto' || language.toLowerCase() === 'unknown') {
    return mode === 'realtime' ? 'auto' : 'unknown';
  }
  const code = languageCodes[language] ?? language;
  const supported = new Set([
    'as-IN', 'bn-IN', 'brx-IN', 'doi-IN', 'en-IN', 'gu-IN', 'hi-IN', 'kn-IN',
    'kok-IN', 'ks-IN', 'mai-IN', 'ml-IN', 'mni-IN', 'mr-IN', 'ne-IN', 'or-IN',
    'pa-IN', 'sa-IN', 'sat-IN', 'sd-IN', 'ta-IN', 'te-IN', 'ur-IN',
  ]);
  if (!supported.has(code)) {
    throw new Error('Tenant STT language must be auto or a supported Indian language');
  }
  return code as SarvamAI.SpeechToTextStreamingLanguageCode
    & SarvamAI.SpeechToTextRealtimeStreamingLanguageCode;
}

function parseJson<T>(raw: RawData): T {
  return JSON.parse(raw.toString()) as T;
}

function stringifyPromptLog(value: unknown): string | null {
  return value === undefined || value === null
    ? null
    : JSON.stringify(value, null, 2);
}

function verifySignature(
  callId: string,
  signature: string,
  sttLanguageCode: string | null,
  sttSignature: string | null,
): boolean {
  const secret = process.env.AGENTSTREAM_SECRET;
  if (!secret) return false;
  const expected = createHmac('sha256', secret).update(callId).digest();
  const supplied = Buffer.from(signature, 'hex');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false;
  if (sttLanguageCode === null) return sttSignature === null;
  if (!sttSignature) return false;
  const expectedStt = createHmac('sha256', secret)
    .update(callId)
    .update('\0')
    .update(sttLanguageCode)
    .digest();
  const suppliedStt = Buffer.from(sttSignature, 'hex');
  return expectedStt.length === suppliedStt.length
    && timingSafeEqual(expectedStt, suppliedStt);
}

function isOptOut(text: string): boolean {
  return /\b(stop|don't call|do not call|remove me|opt[ -]?out|unsubscribe)\b|कॉल मत|फोन मत|बंद करो|फिर मत|फोन करू नका|कॉल करू नका|કૉલ ન કરો|કોલ ન કરો|அழைக்காதீர்கள்|மீண்டும் அழைக்காதீர்கள்|కాల్ చేయకండి|మళ్లీ కాల్ చేయకండి|ಕರೆ ಮಾಡಬೇಡಿ|ಮತ್ತೆ ಕರೆ ಮಾಡಬೇಡಿ|ফোন করবেন না|কল করবেন না/i.test(text);
}

function optOutFarewell(language: string): string {
  const messages: Record<string, string> = {
    Hindi: 'ठीक है। मैं दर्ज करूँगा कि आप आगे कॉल नहीं चाहते। धन्यवाद, नमस्ते।',
    Marathi: 'ठीक आहे. तुम्हाला पुढे कॉल नको आहेत हे मी नोंदवतो. धन्यवाद, नमस्कार.',
    Gujarati: 'બરાબર. તમને આગળથી કૉલ ન જોઈએ તે હું નોંધું છું. આભાર, આવજો.',
    Tamil: 'சரி. இனி அழைப்புகள் வேண்டாம் என்பதை பதிவு செய்கிறேன். நன்றி, வணக்கம்.',
    Telugu: 'సరే. ఇకపై కాల్స్ వద్దని నమోదు చేస్తాను. ధన్యవాదాలు, నమస్కారం.',
    Kannada: 'ಸರಿ. ಇನ್ನು ಕರೆ ಬೇಡವೆಂದು ದಾಖಲಿಸುತ್ತೇನೆ. ಧನ್ಯವಾದಗಳು, ನಮಸ್ಕಾರ.',
    Bengali: 'ঠিক আছে। আর কল চান না বলে নথিভুক্ত করছি। ধন্যবাদ, নমস্কার।',
    English: 'I understand. I will note that you do not want further calls. Goodbye.',
  };
  return messages[language] ?? messages.English;
}

function interruptionPrompt(language: string): string {
  const messages: Record<string, string> = {
    English: 'Go ahead, what were you saying?',
    Hindi: 'जी, बताइए, आप क्या कह रहे थे?',
    Marathi: 'बोला, तुम्ही काय सांगत होतात?',
    Gujarati: 'બોલો, તમે શું કહેતા હતા?',
    Tamil: 'சொல்லுங்கள், நீங்கள் என்ன சொல்ல வந்தீர்கள்?',
    Telugu: 'చెప్పండి, మీరు ఏమి చెప్పాలనుకున్నారు?',
    Kannada: 'ಹೇಳಿ, ನೀವು ಏನು ಹೇಳುತ್ತಿದ್ದಿರಿ?',
    Bengali: 'বলুন, আপনি কী বলছিলেন?',
  };
  return messages[language] ?? messages.English;
}

function noResponseFarewell(language: string): string {
  const messages: Record<string, string> = {
    Hindi: 'मुझे आपकी आवाज़ सुनाई नहीं दी। हम आपसे बाद में संपर्क करेंगे। धन्यवाद, नमस्ते।',
    Marathi: 'मला तुमचा आवाज ऐकू आला नाही. आम्ही पुन्हा संपर्क करू. धन्यवाद, नमस्कार.',
    Gujarati: 'મને તમારો અવાજ સંભળાયો નહીં. અમે પછીથી તમારો સંપર્ક કરીશું. આભાર, આવજો.',
    Tamil: 'உங்கள் குரல் கேட்கவில்லை. நாங்கள் பிறகு தொடர்புகொள்கிறோம். நன்றி, வணக்கம்.',
    Telugu: 'మీ మాట వినిపించలేదు. మేము తర్వాత మిమ్మల్ని సంప్రదిస్తాము. ధన్యవాదాలు, నమస్కారం.',
    Kannada: 'ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸಲಿಲ್ಲ. ನಾವು ನಂತರ ಸಂಪರ್ಕಿಸುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು, ನಮಸ್ಕಾರ.',
    Bengali: 'আপনার কথা শুনতে পাইনি। আমরা পরে যোগাযোগ করব। ধন্যবাদ, নমস্কার।',
    English: "I couldn't hear you. We'll contact you later. Thank you, goodbye.",
  };
  return messages[language] ?? messages.English;
}

export const PLIVO_AUDIO_CHUNK_BYTES = 1600;
export const PLIVO_SAMPLE_RATE = 8000;
export const SARVAM_STT_SAMPLE_RATE = 16000;
export const SARVAM_STT_BATCH_BYTES = SARVAM_STT_SAMPLE_RATE * 2 / 10;

export class Pcm16AudioBatcher {
  private pending = Buffer.alloc(0);

  constructor(private readonly batchBytes = SARVAM_STT_BATCH_BYTES) {
    if (!Number.isInteger(batchBytes) || batchBytes < 2 || batchBytes % 2 !== 0) {
      throw new Error('PCM16 batch size must be an even positive integer');
    }
  }

  add(frame: Buffer): Buffer[] {
    if (frame.length % 2 !== 0) throw new Error('PCM16 audio length must be even');
    this.pending = Buffer.concat([this.pending, frame]);
    const batches: Buffer[] = [];
    while (this.pending.length >= this.batchBytes) {
      batches.push(this.pending.subarray(0, this.batchBytes));
      this.pending = this.pending.subarray(this.batchBytes);
    }
    return batches;
  }

  flush(): Buffer | undefined {
    if (!this.pending.length) return undefined;
    const pending = this.pending;
    this.pending = Buffer.alloc(0);
    return pending;
  }
}

export function pcmToMulaw(pcm: Buffer): Buffer {
  const mulaw = Buffer.allocUnsafe(Math.floor(pcm.length / 2));
  for (let index = 0; index + 1 < pcm.length; index += 2) {
    let sample = pcm.readInt16LE(index);
    const sign = sample < 0 ? 0x80 : 0;
    if (sign) sample = -sample;
    sample = Math.min(sample, 32635);
    sample += 132;

    let exponent = 7;
    for (let mask = 0x4000; exponent > 0 && !(sample & mask); exponent -= 1) {
      mask >>= 1;
    }
    const mantissa = (sample >> (exponent + 3)) & 0x0f;
    mulaw[index / 2] = ~(sign | (exponent << 4) | mantissa);
  }
  return mulaw;
}

export function mulawToPcm(mulaw: Buffer): Buffer {
  const pcm = Buffer.allocUnsafe(mulaw.length * 2);
  for (let index = 0; index < mulaw.length; index += 1) {
    const value = ~mulaw[index] & 0xff;
    const exponent = (value >> 4) & 0x07;
    const mantissa = value & 0x0f;
    let sample = ((mantissa << 3) + 132) << exponent;
    sample -= 132;
    if (value & 0x80) sample = -sample;
    pcm.writeInt16LE(sample, index * 2);
  }
  return pcm;
}

export function resamplePcm16(
  pcm: Buffer,
  inputSampleRate: number,
  outputSampleRate: number,
): Buffer {
  if (pcm.length % 2 !== 0) {
    throw new Error('PCM16 audio length must be even');
  }
  if (!Number.isInteger(inputSampleRate) || inputSampleRate <= 0) {
    throw new Error('Input sample rate must be a positive integer');
  }
  if (!Number.isInteger(outputSampleRate) || outputSampleRate <= 0) {
    throw new Error('Output sample rate must be a positive integer');
  }
  if (inputSampleRate === outputSampleRate) return Buffer.from(pcm);

  const inputSamples = pcm.length / 2;
  if (!inputSamples) return Buffer.alloc(0);
  const outputSamples = Math.max(
    1,
    Math.round(inputSamples * outputSampleRate / inputSampleRate),
  );
  const output = Buffer.allocUnsafe(outputSamples * 2);

  for (let outputIndex = 0; outputIndex < outputSamples; outputIndex += 1) {
    const sourcePosition = outputIndex * inputSampleRate / outputSampleRate;
    const lowerIndex = Math.floor(sourcePosition);
    const upperIndex = Math.min(lowerIndex + 1, inputSamples - 1);
    const fraction = sourcePosition - lowerIndex;
    const lower = pcm.readInt16LE(lowerIndex * 2);
    const upper = pcm.readInt16LE(upperIndex * 2);
    const interpolated = lower + (upper - lower) * fraction;
    output.writeInt16LE(
      Math.max(-32768, Math.min(32767, Math.round(interpolated))),
      outputIndex * 2,
    );
  }
  return output;
}

export function pcm16ToWav(pcm: Buffer, sampleRate: number): Buffer {
  if (pcm.length % 2 !== 0) {
    throw new Error('PCM16 audio length must be even');
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new Error('Sample rate must be a positive integer');
  }

  const channels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + pcm.length, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * blockAlign, 28);
  wav.writeUInt16LE(blockAlign, 32);
  wav.writeUInt16LE(bitsPerSample, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, 44);
  return wav;
}

async function createSpeech(
  text: string,
  language: string,
  onAudio: (audio: Buffer, final: boolean) => Promise<void>,
): Promise<void> {
  const session = new SarvamTtsSession(language);
  try {
    await session.speak(text, onAudio);
  } finally {
    session.close();
  }
}

export class SarvamTtsSession {
  private readonly model: string;
  private readonly speaker: string;
  private socket: SarvamTtsSocket | undefined;
  private opening: Promise<void> | undefined;
  private activeSpeech: {
    onAudio: (audio: Buffer, final: boolean) => Promise<void>;
    resolve: () => void;
    reject: (error: Error) => void;
    audioProcessing: Promise<void>;
    timeout: ReturnType<typeof setTimeout>;
    hasAudio: boolean;
  } | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private reconnectUsed = false;
  private closed = false;

  constructor(
    private readonly language: string,
    private readonly socketFactory: SarvamTtsSocketFactory = (url, apiKey) =>
      new WebSocket(url, { headers: { 'Api-Subscription-Key': apiKey } }),
  ) {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) throw new Error('SARVAM_API_KEY is not configured');
    this.model = process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash';
    if (this.model !== 'bulbul:v4-flash' && this.model !== 'bulbul:v3') {
      throw new Error('SARVAM_TTS_MODEL must be bulbul:v4-flash or bulbul:v3');
    }
    this.speaker = process.env.SARVAM_TTS_SPEAKER
      ?? (this.model === 'bulbul:v4-flash' ? 'shubh_enhi_ads' : 'shubh');
    if (
      (this.model === 'bulbul:v4-flash' && !this.speaker.includes('_'))
      || (this.model === 'bulbul:v3' && this.speaker.includes('_'))
    ) {
      throw new Error('SARVAM_TTS_SPEAKER is incompatible with SARVAM_TTS_MODEL');
    }
  }

  async start(): Promise<void> {
    await this.ensureOpen();
  }

  async speak(
    text: string,
    onAudio: (audio: Buffer, final: boolean) => Promise<void>,
  ): Promise<void> {
    if (this.closed) throw new Error('Sarvam TTS session is closed');
    let audioEmitted = false;
    try {
      await this.ensureOpen();
      await this.sendSpeech(text, async (audio, final) => {
        if (audio.length) audioEmitted = true;
        await onAudio(audio, final);
      });
    } catch (error) {
      if (audioEmitted || this.reconnectUsed || this.closed) throw error;
      this.reconnectUsed = true;
      this.closeSocket();
      await this.ensureOpen();
      await this.sendSpeech(text, onAudio);
    }
  }

  close(): void {
    this.closed = true;
    this.closeSocket();
  }

  private ensureOpen(): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Sarvam TTS session is closed'));
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.opening) return this.opening;

    this.opening = this.openSocket().finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }

  private openSocket(): Promise<void> {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) return Promise.reject(new Error('SARVAM_API_KEY is not configured'));
    const url = new URL('wss://api.sarvam.ai/text-to-speech/ws');
    url.searchParams.set('model', this.model);
    url.searchParams.set('send_completion_event', 'true');
    const socket = this.socketFactory(url, apiKey);
    this.socket = socket;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        this.handleSocketFailure(socket, error);
        reject(error);
      };
      socket.on('open', () => {
        try {
          socket.send(JSON.stringify({
            type: 'config',
            data: {
              language_code: languageCodes[this.language] ?? 'hi-IN',
              speaker: this.speaker,
              pace: 1,
              speech_sample_rate: PLIVO_SAMPLE_RATE,
              output_audio_codec: 'mulaw',
            },
          }), (error) => {
            if (settled) return;
            if (error) {
              fail(error);
              return;
            }
            settled = true;
            this.pingTimer = setInterval(() => {
              if (socket.readyState !== WebSocket.OPEN) return;
              socket.ping(undefined, undefined, (pingError) => {
                if (pingError) this.handleSocketFailure(socket, pingError);
              });
            }, 25_000);
            this.pingTimer.unref();
            resolve();
          });
        } catch (error) {
          fail(error instanceof Error ? error : new Error('Sarvam TTS configuration failed'));
        }
      });
      socket.on('message', (raw) => this.handleMessage(socket, raw));
      socket.on('error', (error) => {
        const failure = error instanceof Error
          ? error
          : new Error('Sarvam TTS WebSocket connection failed');
        if (!settled) fail(failure);
        else this.handleSocketFailure(socket, failure);
      });
      socket.on('unexpected-response', (_request, response) => {
        response.destroy();
        const error = new Error(`Sarvam TTS WebSocket returned HTTP ${response.statusCode ?? 'unknown'}`);
        if (!settled) fail(error);
        else this.handleSocketFailure(socket, error);
      });
      socket.on('close', (code, reason) => {
        const error = new Error(`Sarvam TTS WebSocket closed before completion (${code}: ${reason.toString()})`);
        if (!settled) fail(error);
        else this.handleSocketFailure(socket, error);
      });
    });
  }

  private async sendSpeech(
    text: string,
    onAudio: (audio: Buffer, final: boolean) => Promise<void>,
  ): Promise<void> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error('Sarvam TTS WebSocket is not open');
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        this.finishSpeech(new Error('Sarvam TTS WebSocket timed out'));
      }, 20_000);
      this.activeSpeech = {
        onAudio,
        resolve: () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          resolve();
        },
        reject: (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          reject(error);
        },
        audioProcessing: Promise.resolve(),
        timeout,
        hasAudio: false,
      };
      const send = (message: object) => new Promise<void>((sent, failed) => {
        socket.send(JSON.stringify(message), (error) => error ? failed(error) : sent());
      });
      void send({ type: 'text', data: { text: text.slice(0, 2500) } })
        .then(() => send({ type: 'flush' }))
        .catch((error: unknown) => {
          this.finishSpeech(error instanceof Error ? error : new Error('Sarvam TTS send failed'));
        });
    });
  }

  private handleMessage(socket: SarvamTtsSocket, raw: RawData): void {
    if (socket !== this.socket) return;
    let event: SarvamTtsEvent;
    try {
      event = parseJson<SarvamTtsEvent>(raw);
    } catch {
      this.finishSpeech(new Error('Sarvam TTS WebSocket returned invalid JSON'));
      return;
    }

    const active = this.activeSpeech;
    if (!active) return;
    if (event.type === 'audio' && event.data?.audio) {
      const audio = Buffer.from(event.data.audio, 'base64');
      active.hasAudio = true;
      if (audio.length) {
        active.audioProcessing = active.audioProcessing
          .then(() => active.onAudio(audio, false))
          .catch((error: unknown) => {
            this.finishSpeech(error instanceof Error ? error : new Error('Sarvam TTS audio callback failed'));
          });
      }
    } else if (event.type === 'event' && event.data?.event_type === 'final') {
      if (!active.hasAudio) {
        this.finishSpeech(new Error('Sarvam TTS WebSocket response did not include audio'));
        return;
      }
      void active.audioProcessing
        .then(() => active.onAudio(Buffer.alloc(0), true))
        .then(() => this.finishSpeech())
        .catch((error: unknown) => {
          this.finishSpeech(error instanceof Error ? error : new Error('Sarvam TTS audio streaming failed'));
        });
    } else if (event.type === 'error') {
      this.finishSpeech(new Error(event.data?.message ?? 'Sarvam TTS WebSocket returned an error'));
    }
  }

  private finishSpeech(error?: Error): void {
    const active = this.activeSpeech;
    if (!active) return;
    this.activeSpeech = undefined;
    clearTimeout(active.timeout);
    if (error) active.reject(error);
    else active.resolve();
  }

  private handleSocketFailure(socket: SarvamTtsSocket, error: Error): void {
    if (socket !== this.socket) return;
    this.socket = undefined;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = undefined;
    this.finishSpeech(error);
    if (socket.readyState !== WebSocket.CLOSED && socket.readyState !== WebSocket.CLOSING) {
      socket.terminate();
    }
  }

  private closeSocket(): void {
    const socket = this.socket;
    this.socket = undefined;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = undefined;
    if (socket) {
      if (socket.readyState === WebSocket.OPEN) socket.close();
      else socket.terminate();
    }
    this.finishSpeech(new Error('Sarvam TTS WebSocket was closed'));
  }
}

export async function prepareSpeech(
  text: string,
  language: string,
  produceSpeech: SpeechAudioProducer = createSpeech,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await produceSpeech(text, language, async (audio) => {
    if (audio.length) chunks.push(audio);
  });
  return Buffer.concat(chunks);
}

function getConfiguredNumber(name: string, fallback: number, minimum: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= minimum ? value : fallback;
}

export async function generateReply(
  messages: ChatMessage[],
  callId: string,
  onAttempt?: (telemetry: LlmAttemptTelemetry) => void,
  onRequestConfig?: (config: ChatRequestConfig) => void,
): Promise<StructuredAiResponse | null> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error('SARVAM_API_KEY is not configured');
  const requestConfig: ChatRequestConfig = {
    model: process.env.SARVAM_CHAT_MODEL ?? 'sarvam-105b-conversations',
    max_tokens: getConfiguredNumber('SARVAM_CHAT_MAX_TOKENS', 1200, 300),
    temperature: 0.3,
    response_format: { type: 'json_object' },
  };
  onRequestConfig?.(requestConfig);
  const previousAssistantText = messages
    .slice(0, -1)
    .reverse()
    .find((message) => message.role === 'assistant')
    ?.content;
  const normalizedSpeech = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  let requestMessages = messages;
  let repeatRetryUsed = false;
  let attemptNumber = 0;
  let invalidAttempts = 0;
  const attempt = async (): Promise<StructuredAiResponse | null> => {
    attemptNumber += 1;
    const attemptStartedAt = performance.now();
    const response = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...requestConfig,
        messages: requestMessages,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Sarvam chat returned HTTP ${response.status}`);
    const result = await response.json() as {
      id?: string;
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: unknown; reasoning_content?: unknown };
      }>;
    };
    const choice = result.choices?.[0];
    const rawContent = typeof choice?.message?.content === 'string'
      ? choice.message.content
      : '';
    const content = rawContent.trim();
    const parseResult = content ? parseStructuredAiResponseWithDiagnostics(content) : null;
    const parsed = parseResult?.response ?? null;
    const telemetry: LlmAttemptTelemetry = {
      requestId: result.id ?? response.headers.get('x-request-id'),
      finishReason: choice?.finish_reason ?? null,
      rawContentLength: rawContent.length,
      content: rawContent,
      normalizedFields: parseResult?.normalizedFields ?? [],
      fallbackUsed: parsed === null,
      requestMessages,
    };
    console.info(JSON.stringify({
      event: 'voice_llm_attempt',
      callId,
      attempt: attemptNumber,
      requestId: telemetry.requestId,
      finishReason: telemetry.finishReason,
      durationMs: Math.round(performance.now() - attemptStartedAt),
      rawContentLength: telemetry.rawContentLength,
      content: telemetry.content,
      normalizedFields: telemetry.normalizedFields,
      fallbackUsed: telemetry.fallbackUsed,
    }));
    onAttempt?.(telemetry);
    return parsed;
  };

  while (invalidAttempts < 2) {
    const parsed = await attempt();
    if (!parsed) {
      invalidAttempts += 1;
      continue;
    }
    if (
      !repeatRetryUsed
      && previousAssistantText
      && normalizedSpeech(parsed.speech_text) === normalizedSpeech(previousAssistantText)
    ) {
      repeatRetryUsed = true;
      invalidAttempts = 0;
      const systemIndex = requestMessages.findIndex((message) => message.role === 'system');
      const instructionIndex = systemIndex >= 0 ? systemIndex + 1 : 0;
      requestMessages = [
        ...requestMessages.slice(0, instructionIndex),
        {
          role: 'system',
          content: 'Your last reply repeated your previous reply. Answer the customer’s latest message directly without repeating it. Follow the system prompt and return only its required JSON object.',
        },
        ...requestMessages.slice(instructionIndex),
      ];
      continue;
    }
    return parsed;
  }
  return null;
}

async function sendSpeech(
  text: string,
  context: AgentCallContext,
  plivo: WebSocket,
  generation: number,
  currentGeneration: () => number,
  onFirstAudioSent?: () => void,
  produceSpeech: (
    speechText: string,
    onAudio: (audio: Buffer, final: boolean) => Promise<void>,
  ) => Promise<void> = (speechText, onAudio) => createSpeech(speechText, context.language, onAudio),
): Promise<boolean> {
  let pendingMulaw = Buffer.alloc(0);
  let firstAudioSent = false;
  let cancelled = false;
  const sendChunk = async (chunk: Buffer) => {
    if (generation !== currentGeneration() || plivo.readyState !== WebSocket.OPEN) {
      cancelled = true;
      return;
    }
    const payload = JSON.stringify({
      event: 'playAudio',
      media: {
        contentType: 'audio/x-mulaw',
        sampleRate: PLIVO_SAMPLE_RATE,
        payload: chunk.toString('base64'),
      },
    });
    await new Promise<void>((resolve, reject) => {
      plivo.send(payload, (error) => error ? reject(error) : resolve());
    });
    if (!firstAudioSent) {
      firstAudioSent = true;
      onFirstAudioSent?.();
    }
  };

  await produceSpeech(text, async (audio, final) => {
    pendingMulaw = Buffer.concat([pendingMulaw, audio]);
    while (pendingMulaw.length >= PLIVO_AUDIO_CHUNK_BYTES) {
      const chunk = pendingMulaw.subarray(0, PLIVO_AUDIO_CHUNK_BYTES);
      pendingMulaw = pendingMulaw.subarray(PLIVO_AUDIO_CHUNK_BYTES);
      await sendChunk(chunk);
    }
    if (final && pendingMulaw.length) {
      await sendChunk(pendingMulaw);
      pendingMulaw = Buffer.alloc(0);
    }
  });
  return !cancelled && generation === currentGeneration();
}

async function sendPreparedSpeech(
  audio: Buffer,
  plivo: WebSocket,
  generation: number,
  currentGeneration: () => number,
  onFirstAudioSent?: () => void,
): Promise<boolean> {
  let firstAudioSent = false;
  for (let offset = 0; offset < audio.length; offset += PLIVO_AUDIO_CHUNK_BYTES) {
    if (generation !== currentGeneration() || plivo.readyState !== WebSocket.OPEN) return false;
    const chunk = audio.subarray(offset, offset + PLIVO_AUDIO_CHUNK_BYTES);
    await new Promise<void>((resolve, reject) => {
      plivo.send(JSON.stringify({
        event: 'playAudio',
        media: {
          contentType: 'audio/x-mulaw',
          sampleRate: PLIVO_SAMPLE_RATE,
          payload: chunk.toString('base64'),
        },
      }), (error) => error ? reject(error) : resolve());
    });
    if (!firstAudioSent) {
      firstAudioSent = true;
      onFirstAudioSent?.();
    }
  }
  return true;
}

function customerData(context: AgentCallContext): Record<string, unknown> {
  return {
    name: context.customerName,
    mobileNumber: context.mobileNumber,
    preferredLanguage: context.preferredLanguage ?? context.language,
    contractNumber: context.contractNumber,
    purchaseDescription: context.purchaseDescription,
    pendingAmount: context.pendingAmount,
    dueDate: context.dueDate,
    paymentStatus: context.paymentStatus,
    notes: context.customerNotes,
  };
}

function toCallOutcome(outcome: PaymentOutcome): CallOutcome {
  return outcome as CallOutcome;
}

function unclearSpeech(language: string): string {
  const messages: Record<string, string> = {
    English: "I couldn't hear you clearly, could you say that again?",
    Hindi: 'मुझे आपकी बात साफ़ सुनाई नहीं दी। क्या आप फिर से कहेंगे?',
    Marathi: 'मला तुमचे बोलणे स्पष्ट ऐकू आले नाही. कृपया पुन्हा सांगाल का?',
  };
  return messages[language] ?? messages.English;
}

export function fallbackStructuredResponse(
  context: Pick<AgentCallContext, 'language'>,
): StructuredAiResponse {
  return {
    speech_text: unclearSpeech(context.language),
    intent: 'UNCLEAR_RESPONSE',
    payment_date: null,
    payment_reason: null,
    call_status: 'CONVERSATION_COMPLETED',
    next_action: 'wait',
    requires_followup: false,
  };
}

function openingMessages(context: AgentCallContext) {
  const configuredExtensionLimit = Number(process.env.PAYMENT_EXTENSION_LIMIT_DAYS ?? 30);
  const extensionLimitDays = Number.isFinite(configuredExtensionLimit) && configuredExtensionLimit >= 0
    ? configuredExtensionLimit
    : 30;
  const timeZone = context.language === 'Marathi'
    ? 'Asia/Kolkata'
    : process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata';
  const dateContext = buildPaymentCallDateContext(
    context.dueDate,
    new Date(),
    timeZone,
    extensionLimitDays,
  );
  return buildCallOpeningSegments({
    ...context,
    daysOverdue: dateContext.daysOverdue,
  });
}

function politeFarewell(language: string): string {
  const messages: Record<string, string> = {
    English: 'Sorry to disturb you. Thank you, goodbye.',
    Hindi: 'असुविधा के लिए क्षमा करें। धन्यवाद, नमस्ते।',
    Marathi: 'त्रास दिल्याबद्दल क्षमस्व. धन्यवाद, नमस्कार.',
  };
  return messages[language] ?? messages.English;
}

function providerFailureApology(language: string): string {
  const messages: Record<string, string> = {
    English: 'Sorry, we are having a technical issue. We will contact you later. Goodbye.',
    Hindi: 'क्षमा करें, तकनीकी समस्या आ रही है। हम बाद में संपर्क करेंगे। नमस्ते।',
    Marathi: 'क्षमस्व, तांत्रिक अडचण आली आहे. आम्ही नंतर संपर्क करू. नमस्कार.',
  };
  return messages[language] ?? messages.English;
}

async function hangupPlivoCall(
  prisma: PrismaClient,
  callId: string,
  tenantId: string,
  reason: string,
): Promise<void> {
  const call = await prisma.call.findFirst({
    where: { id: callId, tenantId },
    select: { providerCallId: true },
  });
  if (!call?.providerCallId) {
    throw new Error('Plivo call UUID is unavailable for hangup');
  }
  const authId = process.env.PLIVO_AUTH_ID;
  const authToken = process.env.PLIVO_AUTH_TOKEN;
  if (!authId || !authToken) throw new Error('Plivo hangup credentials are not configured');
  const response = await fetch(
    `https://api.plivo.com/v1/Account/${encodeURIComponent(authId)}/Call/${encodeURIComponent(call.providerCallId)}/`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Basic ${Buffer.from(`${authId}:${authToken}`).toString('base64')}`,
      },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error(`Plivo hangup returned HTTP ${response.status}`);
  console.info(JSON.stringify({ event: 'call_hangup_requested', callId, reason }));
}

function startSarvamSocket(
  context: Pick<AgentCallContext, 'tenantSttLanguageCode'>,
): Promise<SarvamConnection> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error('SARVAM_API_KEY is not configured');
  const model = process.env.SARVAM_STT_MODEL ?? 'saaras:v4';
  const mode = process.env.SARVAM_STT_MODE ?? 'legacy';
  if (mode !== 'realtime' && mode !== 'legacy') {
    throw new Error('SARVAM_STT_MODE must be realtime or legacy');
  }
  const allowedModels = mode === 'realtime'
    ? ['saaras:v4', 'saaras:v3-realtime']
    : ['saaras:v4', 'saaras:v3'];
  if (!allowedModels.includes(model)) {
    throw new Error(`SARVAM_STT_MODEL must be ${allowedModels.join(' or ')} for ${mode} STT`);
  }
  const sttLanguage = configuredSttLanguage(context.tenantSttLanguageCode, mode);
  const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });
  const normalizedModel = model === 'saaras:v3'
    ? mode === 'realtime' ? 'saaras:v3-realtime' : 'saaras:v3'
    : model;

  return (async () => {
    if (mode === 'realtime') {
      const socket = await client.speechToTextRealtimeStreaming.connect({
          language_code: sttLanguage as SarvamAI.SpeechToTextRealtimeStreamingLanguageCode,
          model: normalizedModel as SarvamAI.SpeechToTextRealtimeStreamingModel,
          endpointing: 'vad',
          encoding: 'linear16',
          sample_rate: String(SARVAM_STT_SAMPLE_RATE),
          'Api-Subscription-Key': apiKey,
          reconnectAttempts: 0,
        });
      const connection = createSarvamConnection(
        () => socket.readyState,
        (_wavAudio, pcmAudio) => {
          socket.sendRealtimeAudioInput({ event: 'audio_input', audio: pcmAudio });
        },
        () => {},
        () => socket.close(),
      );
      socket.on('open', () => connection.emitOpen());
      socket.on('message', (event) => {
        if (event.event === 'vad.speech_start') {
          connection.emitMessage({ type: 'events', data: { signal_type: 'START_SPEECH' } });
        } else if (event.event === 'vad.speech_end') {
          connection.emitMessage({ type: 'events', data: { signal_type: 'END_SPEECH' } });
        } else if (event.event === 'transcript.final') {
          connection.emitMessage({
            type: 'data',
            data: {
              transcript: event.text,
              confidence: event.language_confidence,
              language_code: event.language,
            },
          });
        } else if (event.event === 'error') {
          connection.emitMessage({
            type: 'error',
            data: { code: event.code, error: event.message },
          });
        }
      });
      socket.on('error', (error) => connection.emitError(error));
      socket.on('close', (event) => connection.emitClose(event.code, event.reason));
      await waitForSarvamSocketOpen(() => socket.waitForOpen(), () => socket.close());
      return connection;
    }

    const socket = await client.speechToTextStreaming.connect({
          'language-code': sttLanguage as SarvamAI.SpeechToTextStreamingLanguageCode,
          model: normalizedModel as SarvamAI.SpeechToTextStreamingModel,
          input_audio_codec: 'wav',
          sample_rate: String(SARVAM_STT_SAMPLE_RATE),
          'Api-Subscription-Key': apiKey,
          high_vad_sensitivity: 'false',
          vad_signals: 'true',
          reconnectAttempts: 0,
        });
    const connection = createSarvamConnection(
      () => socket.readyState,
      (wavAudio) => {
        socket.transcribe({
          audio: wavAudio,
          sample_rate: SARVAM_STT_SAMPLE_RATE,
          encoding: 'audio/wav',
        });
      },
      () => socket.flush(),
      () => socket.close(),
    );
    socket.on('open', () => connection.emitOpen());
    socket.on('message', (event) => {
      if (event.type === 'data' && 'transcript' in event.data) {
        connection.emitMessage({
          type: 'data',
          data: {
            transcript: event.data.transcript,
            confidence: 'language_probability' in event.data
              ? event.data.language_probability ?? undefined
              : undefined,
            language_code: 'language_code' in event.data
              ? event.data.language_code
              : undefined,
          },
        });
      } else if (event.type === 'events' && 'signal_type' in event.data) {
        connection.emitMessage({
          type: 'events',
          data: { signal_type: event.data.signal_type },
        });
      } else if (event.type === 'error' && 'error' in event.data) {
        connection.emitMessage({
          type: 'error',
          data: {
            code: 'code' in event.data ? event.data.code : 'unknown',
            error: event.data.error,
          },
        });
      }
    });
    socket.on('error', (error) => connection.emitError(error));
    socket.on('close', (event) => connection.emitClose(event.code, event.reason));
    await waitForSarvamSocketOpen(() => socket.waitForOpen(), () => socket.close());
    return connection;
  })();
}

interface PreparedCallStt {
  connection: SarvamConnection;
  ageMs: number;
}

interface PreparedCallSttEntry {
  connection: Promise<SarvamConnection | undefined>;
  expiresAt: number;
  expiryTimer: NodeJS.Timeout;
  connectedAt?: number;
}

const preparedCallStt = new Map<string, PreparedCallSttEntry>();
const maxPreparedCallStt = 16;
const preparedCallSttTtlMs = 60_000;

export function prewarmCallStt(callId: string, context: AgentCallContext): boolean {
  if (preparedCallStt.has(callId)) return true;
  if (preparedCallStt.size >= maxPreparedCallStt) {
    console.warn(JSON.stringify({
      event: 'sarvam_stt_preconnect_skipped',
      callId,
      timestamp: new Date().toISOString(),
      reason: 'preconnect_capacity_reached',
      capacity: maxPreparedCallStt,
    }));
    return false;
  }

  const startedAt = performance.now();
  console.info(JSON.stringify({
    event: 'sarvam_stt_preconnect_started',
    callId,
    timestamp: new Date().toISOString(),
  }));

  let entry: PreparedCallSttEntry;
  const connection = Promise.resolve()
    .then(() => startSarvamSocket(context))
    .then((socket) => {
      entry.connectedAt = performance.now();
      console.info(JSON.stringify({
        event: 'sarvam_stt_preconnect_opened',
        callId,
        timestamp: new Date().toISOString(),
        durationMs: Math.round(entry.connectedAt - startedAt),
      }));
      return socket;
    })
    .catch((error: unknown) => {
      console.error(JSON.stringify({
        event: 'sarvam_stt_preconnect_failed',
        callId,
        timestamp: new Date().toISOString(),
        durationMs: Math.round(performance.now() - startedAt),
        message: error instanceof Error ? error.message : 'unknown error',
      }));
      return undefined;
    });
  const expiresAt = Date.now() + preparedCallSttTtlMs;
  const expiryTimer = setTimeout(() => {
    if (preparedCallStt.get(callId) !== entry) return;
    preparedCallStt.delete(callId);
    console.info(JSON.stringify({
      event: 'sarvam_stt_preconnect_expired',
      callId,
      timestamp: new Date().toISOString(),
      ttlMs: preparedCallSttTtlMs,
    }));
    void connection.then((socket) => socket?.close());
  }, preparedCallSttTtlMs);
  expiryTimer.unref();
  entry = { connection, expiresAt, expiryTimer };
  preparedCallStt.set(callId, entry);
  return true;
}

export async function takePrewarmedCallStt(callId: string): Promise<PreparedCallStt | undefined> {
  const entry = preparedCallStt.get(callId);
  if (!entry) return undefined;
  preparedCallStt.delete(callId);
  clearTimeout(entry.expiryTimer);

  const connection = await entry.connection;
  if (!connection || connection.readyState !== WebSocket.OPEN) {
    connection?.close();
    return undefined;
  }
  return {
    connection,
    ageMs: entry.connectedAt
      ? Math.round(performance.now() - entry.connectedAt)
      : Math.round(performance.now() - (entry.expiresAt - preparedCallSttTtlMs)),
  };
}

export function discardPrewarmedCallStt(callId: string): void {
  const entry = preparedCallStt.get(callId);
  if (!entry) return;
  preparedCallStt.delete(callId);
  clearTimeout(entry.expiryTimer);
  void entry.connection.then((connection) => connection?.close());
}

export function startAgentStreamServer(redis: IORedis, prisma: PrismaClient): WebSocketServer {
  const port = Number(process.env.PORT ?? process.env.AGENTSTREAM_PORT ?? 3002);
  const server = new WebSocketServer({
    port,
    host: '0.0.0.0',
    path: '/agent',
    maxPayload: 1024 * 1024,
  });

  server.on('connection', (plivo, request) => {
    const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    const callId = requestUrl.searchParams.get('callId') ?? '';
    const signature = requestUrl.searchParams.get('signature') ?? '';
    const sttLanguageCodeParameter = requestUrl.searchParams.get('sttLanguageCode');
    const sttSignature = requestUrl.searchParams.get('sttSignature');
    if (!verifySignature(callId, signature, sttLanguageCodeParameter, sttSignature)) {
      plivo.close(1008, 'Invalid stream authorization');
      return;
    }
    const sttLanguageCode = sttLanguageCodeParameter && sttLanguageCodeParameter !== '__default__'
      ? sttLanguageCodeParameter
      : undefined;

    const streamConnectedAt = performance.now();
    const logStreamTiming = (event: string, details: Record<string, unknown> = {}) => {
      console.info(JSON.stringify({
        event,
        callId,
        timestamp: new Date().toISOString(),
        elapsedMs: Math.round(performance.now() - streamConnectedAt),
        ...details,
      }));
    };
    logStreamTiming('agent_stream_connected');

    let handleReadyPlivoMessage: (
      raw: RawData,
      receivedAt: number,
      bufferedMessageCount?: number,
    ) => void = () => {};
    const activatePlivoMessageBuffer = createPlivoMessageBuffer(
      plivo,
      (raw, receivedAt, bufferedMessageCount) =>
        handleReadyPlivoMessage(raw, receivedAt, bufferedMessageCount),
      (bufferedMessages) => {
        logStreamTiming('plivo_early_message_buffer_full', { bufferedMessages });
        plivo.close(1013, 'Stream setup is taking too long');
      },
    );

    const contextLookupStartedAt = performance.now();
    logStreamTiming('call_context_lookup_started');
    const contextPromise = redis.get(`agent-call:${callId}`).then((serializedContext) => {
      logStreamTiming('call_context_lookup_completed', {
        durationMs: Math.round(performance.now() - contextLookupStartedAt),
        contextFound: Boolean(serializedContext),
        contextBytes: serializedContext ? Buffer.byteLength(serializedContext) : 0,
      });
      return serializedContext;
    });
    const sttStartupPromise = takePrewarmedCallStt(callId).then(async (prewarmedStt) => {
      if (prewarmedStt) return { prewarmedStt, connection: prewarmedStt.connection };
      if (sttLanguageCodeParameter === null) {
        return { prewarmedStt: undefined, connection: undefined };
      }

      const sttConnectionStartedAt = performance.now();
      logStreamTiming('sarvam_stt_connection_started', {
        mode: process.env.SARVAM_STT_MODE ?? 'legacy',
        fallback: 'parallel_cold_connect',
      });
      try {
        const connection = await startSarvamSocket({
          tenantSttLanguageCode: sttLanguageCode,
        });
        logStreamTiming('sarvam_stt_connection_opened', {
          durationMs: Math.round(performance.now() - sttConnectionStartedAt),
          mode: process.env.SARVAM_STT_MODE ?? 'legacy',
        });
        return { prewarmedStt: undefined, connection };
      } catch (error) {
        return {
          prewarmedStt: undefined,
          connection: undefined,
          error,
          durationMs: Math.round(performance.now() - sttConnectionStartedAt),
        };
      }
    });
    void Promise.all([contextPromise, sttStartupPromise]).then(async ([serializedContext, sttStartup]) => {
      const prewarmedStt = sttStartup.prewarmedStt;
      if (!serializedContext) {
        logStreamTiming('agent_call_context_missing');
        sttStartup.connection?.close();
        plivo.close(1008, 'Call context expired');
        return;
      }
      if (plivo.readyState !== WebSocket.OPEN) {
        sttStartup.connection?.close();
        return;
      }

      const contextParseStartedAt = performance.now();
      const context = JSON.parse(serializedContext) as AgentCallContext;
      const ttsSession = new SarvamTtsSession(context.language);
      logStreamTiming('call_context_parsed', {
        durationMs: Math.round(performance.now() - contextParseStartedAt),
      });
      const handleSarvamStartFailure = async (error: unknown, durationMs: number) => {
        logStreamTiming('sarvam_stt_connection_failed', { durationMs });
        console.error(JSON.stringify({
          event: 'sarvam_stream_start_failed',
          callId,
          timestamp: new Date().toISOString(),
          message: error instanceof Error ? error.message : 'unknown error',
        }));
        try {
          await sendSpeech(providerFailureApology(context.language), context, plivo, 0, () => 0);
          await new Promise((resolve) => setTimeout(resolve, 250));
          await hangupPlivoCall(prisma, callId, context.tenantId, 'speech_provider_failure');
        } catch (hangupError) {
          console.error(JSON.stringify({
            event: 'provider_failure_hangup_failed',
            callId,
            message: hangupError instanceof Error ? hangupError.message : 'unknown error',
          }));
        } finally {
          plivo.close(1011, 'Speech recognition failed');
          await prisma.call.updateMany({
            where: { id: callId, tenantId: context.tenantId },
            data: {
              status: CallStatus.FAILED,
              endedAt: new Date(),
              outcome: 'provider failed',
              outcomeType: CallOutcome.PROVIDER_FAILED,
              outcomeAt: new Date(),
              outcomeProcessedAt: new Date(),
              summary: 'Speech recognition failed during the call.',
              transcript: `Agent: ${providerFailureApology(context.language)}`,
            },
          });
          await redis.del(`agent-call:${callId}`);
        }
      };
      let sarvam = sttStartup.connection;
      const sttMetadataMismatch = (
        sttLanguageCode !== undefined
        && sttLanguageCode !== context.tenantSttLanguageCode
      );
      if (sttMetadataMismatch) {
        logStreamTiming('sarvam_stt_language_metadata_mismatch');
        sarvam?.close();
        sarvam = undefined;
      }
      if (prewarmedStt) {
        logStreamTiming('sarvam_stt_preconnect_reused', {
          ageMs: prewarmedStt.ageMs,
          mode: process.env.SARVAM_STT_MODE ?? 'legacy',
        });
      }
      if (!sttMetadataMismatch && sttStartup.error !== undefined) {
        await handleSarvamStartFailure(sttStartup.error, sttStartup.durationMs ?? 0);
        return;
      }
      if (!sarvam || sarvam.readyState !== WebSocket.OPEN) {
        sarvam?.close();
        const sttConnectionStartedAt = performance.now();
        logStreamTiming('sarvam_stt_connection_started', {
          mode: process.env.SARVAM_STT_MODE ?? 'legacy',
          fallback: prewarmedStt ? 'preconnect_closed' : 'context_metadata_unavailable',
        });
        try {
          sarvam = await startSarvamSocket(context);
          logStreamTiming('sarvam_stt_connection_opened', {
            durationMs: Math.round(performance.now() - sttConnectionStartedAt),
            mode: process.env.SARVAM_STT_MODE ?? 'legacy',
          });
        } catch (error) {
          await handleSarvamStartFailure(
            error,
            Math.round(performance.now() - sttConnectionStartedAt),
          );
          return;
        }
      }
      if (plivo.readyState !== WebSocket.OPEN) {
        sarvam.close();
        logStreamTiming('agent_stream_closed_during_setup');
        return;
      }
      let streamSid = '';
      let generation = 0;
      let aiTurnNumber = 0;
      let hasStarted = false;
      let streamStopped = false;
      const greetingTranscriptGate = new InitialGreetingTranscriptGate<{
        text: string;
        confidence?: number;
        languageCode?: string;
        timestamp: string;
        speechDurationMs?: number;
        levelSignal?: TranscriptLevelSignal;
      }>();
      let lastGreetingWaitState = '';
      let replyQueue = Promise.resolve();
      let aiSpeaking = false;
      let aiReplyActive = false;
      let activeReplyText = '';
      let turnLocked = false;
      let vadSpeechSeen = false;
      let vadSpeechStartedAt = 0;
      let vadSpeechEndedAt = 0;
      const levelTracker = new CallLevelTracker();
      let briefInterruptionPromptPending = false;
      let awaitingBriefInterruptionTranscript = false;
      let briefInterruptionTranscript: {
        text: string;
        confidence?: number;
        languageCode?: string;
        timestamp: string;
        speechDurationMs?: number;
        levelSignal?: TranscriptLevelSignal;
      } | undefined;
      let skipGreetingFollowUp = false;
      let processDeferredTranscript = () => {};
      let promptAfterBriefInterruption = () => {};
      let awaitingInitialGreetingTranscript = false;
      let pendingTranscriptConfidence: number | undefined;
      let pendingTranscriptLanguage: string | undefined;
      let pendingTranscriptTimestamp = '';
      let resolveInitialGreetingReply: (() => void) | undefined;
      let resolveSpeechEnd: (() => void) | undefined;
      let deferredTranscriptWhileAiSpeaking: {
        text: string;
        confidence?: number;
        languageCode?: string;
        timestamp: string;
        speechDurationMs?: number;
        levelSignal?: TranscriptLevelSignal;
      } | undefined;
      const conversationMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      let finalizePromise: Promise<void> | null = null;
      const audioQueue: Array<{ wavAudio: string; pcmAudio: string }> = [];
      const audioDump: Buffer[] = [];
      const sttAudioBatcher = new Pcm16AudioBatcher();
      let currentStage: ConversationStage = 'GREETING';
      let previousIntent: CustomerIntent | null = null;
      let paymentReason: string | null = null;
      let promisedPaymentDate: string | null = null;
      let requiresFollowup = false;
      let followUpReason: string | null = null;
      let paymentClaimedPaid = false;
      let unproductiveTurns = 0;
      let consecutiveLikelyBackgroundTurns = 0;
      let noisyLinePrompted = false;
      let pendingDateConfirmation: string | null = null;
      let endRequested = false;
      let silenceTimer: NodeJS.Timeout | undefined;
      let silenceTimerGeneration = 0;
      let speechActivityGeneration = 0;
      let lastProcessedTranscript = '';
      let lastProcessedTranscriptAt = 0;
      const silenceRetryTracker = new SilenceRetryTracker();
      const interruptedSpeechTracker = new InterruptedSpeechTracker();
      const defaultSilenceTimeoutMs = 8000;
      const configuredSilenceTimeout = Number(process.env.CALL_SILENCE_TIMEOUT_MS ?? defaultSilenceTimeoutMs);
      const silenceTimeoutMs = Number.isFinite(configuredSilenceTimeout) && configuredSilenceTimeout >= 5000
        ? Math.min(configuredSilenceTimeout, 10_000)
        : defaultSilenceTimeoutMs;
      const configuredExtensionLimit = Number(process.env.PAYMENT_EXTENSION_LIMIT_DAYS ?? 30);
      const extensionLimit = Number.isFinite(configuredExtensionLimit) && configuredExtensionLimit >= 0
        ? configuredExtensionLimit
        : 30;
      const timeZone = process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata';
      const backgroundSignalMode = process.env.BACKGROUND_SIGNAL_MODE ?? 'shadow';
      if (!['off', 'shadow', 'active'].includes(backgroundSignalMode)) {
        throw new Error('BACKGROUND_SIGNAL_MODE must be off, shadow, or active');
      }

      const levelLogFields = (signal?: TranscriptLevelSignal) => ({
        levelDb: roundedDb(signal?.levelDb),
        snrDb: roundedDb(signal?.snrDb),
        relativeDb: roundedDb(signal?.relativeDb),
        levelClass: signal?.levelClass ?? 'unknown',
        noiseFloorDb: roundedDb(signal?.noiseFloorDb ?? levelTracker.noiseFloorDb),
      });

      const clearSilenceTimer = () => {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = undefined;
      };
      let playbackCheckpointSequence = 0;
      const playbackCheckpoints = new PlaybackCheckpointTracker();

      const clearPlivoAudio = () => {
        if (!streamSid || plivo.readyState !== WebSocket.OPEN) return;
        plivo.send(JSON.stringify({ event: 'clearAudio', streamId: streamSid }), (error) => {
          if (error) {
            console.error(JSON.stringify({
              event: 'plivo_clear_audio_failed',
              callId,
              message: error.message,
            }));
          }
        });
      };
      const resolvePendingPlayback = (played: boolean) => {
        playbackCheckpoints.resolveAll(played);
      };
      const waitForPlaybackCheckpoint = (armSilenceAfterPlayback: boolean) => new Promise<void>((resolve) => {
        const name = `reply-${++playbackCheckpointSequence}`;
        let settled = false;
        let timeout: ReturnType<typeof setTimeout>;
        const finish = (played: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          aiSpeaking = false;
          if (played && armSilenceAfterPlayback && !endRequested) {
            armSilenceTimer(speechActivityGeneration, currentStage);
          }
          resolve();
        };
        playbackCheckpoints.register(name, finish);
        timeout = setTimeout(() => {
          logStreamTiming('voice_reply_checkpoint_timeout', { checkpointName: name });
          finish(true);
        }, 3000);
        if (!streamSid || plivo.readyState !== WebSocket.OPEN) {
          finish(false);
          return;
        }
        plivo.send(JSON.stringify({ event: 'checkpoint', streamId: streamSid, name }), (error) => {
          if (error) {
            console.error(JSON.stringify({
              event: 'plivo_checkpoint_send_failed',
              callId,
              checkpointName: name,
              message: error.message,
            }));
            finish(false);
          }
        });
      });
      const bargeInDetector = new BargeInDetector(() => {
        const nextGeneration = invalidateSpeechGeneration(aiSpeaking, generation, clearPlivoAudio);
        if (nextGeneration === generation) return;
        generation = nextGeneration;
        aiSpeaking = false;
        turnLocked = false;
        clearSilenceTimer();
        logStreamTiming('voice_barge_in_triggered');
      });

      const persistWorkflow = async (
        stage: ConversationStage,
        response: StructuredAiResponse,
        completed: boolean,
        outcomeOverride?: CallOutcome,
      ) => {
        const outcomeType = outcomeOverride ?? toCallOutcome(response.call_status);
        await prisma.call.updateMany({
          where: {
            id: callId,
            tenantId: context.tenantId,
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
          data: {
            conversationStage: stage,
            promisedPaymentDate: promisedPaymentDate ? new Date(`${promisedPaymentDate}T00:00:00.000Z`) : undefined,
            paymentReason,
            paymentClaimedPaid,
            requiresFollowup,
            followUpReason,
            ...(completed
              ? {
                  status: CallStatus.COMPLETED,
                  endedAt: new Date(),
                  outcome: response.call_status.replaceAll('_', ' ').toLowerCase(),
                  outcomeType,
                  outcomeAt: new Date(),
                }
              : {}),
          },
        });
      };

      const persistAiTurn = async (
        response: StructuredAiResponse,
        audit: CallAiTurnAudit,
      ) => {
        aiTurnNumber += 1;
        await prisma.callAiTurn.create({
          data: {
            tenantId: context.tenantId,
            callId,
            turnNumber: aiTurnNumber,
            source: audit.source,
            dialogueStage: audit.dialogueStage,
            customerInput: audit.customerInput,
            promptContextJson: stringifyPromptLog(audit.promptContext),
            systemPrompt: audit.systemPrompt ?? null,
            requestMessagesJson: stringifyPromptLog(audit.requestMessages),
            modelConfigJson: stringifyPromptLog(audit.requestConfig),
            modelAttemptsJson: stringifyPromptLog(audit.modelAttempts),
            structuredResponseJson: stringifyPromptLog(audit.structuredResponse),
            spokenResponse: response.speech_text,
            modelName: audit.modelName ?? null,
            generationError: audit.generationError ?? null,
            fallbackUsed: audit.fallbackUsed ?? false,
          },
        });
      };

      const ruleAudit = (
        dialogueStage: string,
        customerInput: string | null,
      ): CallAiTurnAudit => ({
        source: CallAiTurnSource.RULE,
        dialogueStage,
        customerInput,
      });

      const reply = (
        response: StructuredAiResponse,
        audit: CallAiTurnAudit,
        closeAfter = false,
        preparedAudio?: Buffer,
        auditAfterFirstAudio = false,
        armSilenceAfterPlayback = true,
      ): Promise<void> => {
        const queuedReply = replyQueue.then(async () => {
          const isGreeting = response.intent === 'GREETING';
          let auditStarted = false;
          const writeAudit = async () => {
            const auditWriteStartedAt = performance.now();
            logStreamTiming('voice_reply_audit_write_started', {
              dialogueStage: audit.dialogueStage,
              source: audit.source,
            });
            try {
              await persistAiTurn(response, audit);
              logStreamTiming('voice_reply_audit_write_completed', {
                dialogueStage: audit.dialogueStage,
                source: audit.source,
                durationMs: Math.round(performance.now() - auditWriteStartedAt),
              });
            } catch (error) {
              logStreamTiming('voice_reply_audit_write_failed', {
                dialogueStage: audit.dialogueStage,
                source: audit.source,
                durationMs: Math.round(performance.now() - auditWriteStartedAt),
              });
              throw error;
            }
          };
          if (!auditAfterFirstAudio) {
            auditStarted = true;
            await writeAudit();
          }
          conversationMessages.push({ role: 'assistant', content: response.speech_text });
          previousIntent = response.intent;
          aiSpeaking = true;
          aiReplyActive = true;
          activeReplyText = response.speech_text;
          const playbackStartedAt = performance.now();
          const ttsStartedAt = performance.now();
          logStreamTiming('voice_reply_audio_playback_started', {
            dialogueStage: audit.dialogueStage,
            audioSource: preparedAudio ? 'prepared' : 'live_tts',
          });
          const onFirstAudioSent = () => {
            logStreamTiming(isGreeting ? 'call_greeting_first_audio_sent' : 'voice_reply_first_audio_sent', {
              dialogueStage: audit.dialogueStage,
              audioSource: preparedAudio ? 'prepared' : 'live_tts',
              timeSincePlaybackStartedMs: Math.round(performance.now() - playbackStartedAt),
              ttsToPlivoMs: preparedAudio ? null : Math.round(performance.now() - ttsStartedAt),
            });
            if (auditAfterFirstAudio && !auditStarted) {
              auditStarted = true;
              void writeAudit().catch(() => undefined);
            }
          };
          try {
            let audioSent: boolean;
            if (preparedAudio) {
              audioSent = await sendPreparedSpeech(
                preparedAudio,
                plivo,
                generation,
                () => generation,
                onFirstAudioSent,
              );
            } else {
              audioSent = await sendSpeech(
                response.speech_text,
                context,
                plivo,
                generation,
                () => generation,
                onFirstAudioSent,
                async (speechText, onAudio) => {
                  let firstTtsAudioLogged = false;
                  await ttsSession.speak(speechText, async (audio, final) => {
                    if (audio.length && !firstTtsAudioLogged) {
                      firstTtsAudioLogged = true;
                      logStreamTiming('voice_tts_first_audio', {
                        dialogueStage: audit.dialogueStage,
                        durationMs: Math.round(performance.now() - ttsStartedAt),
                      });
                    }
                    await onAudio(audio, final);
                  });
                },
              );
            }
            if (!audioSent) return;
            await waitForPlaybackCheckpoint(armSilenceAfterPlayback);
            logStreamTiming('voice_reply_audio_playback_completed', {
              dialogueStage: audit.dialogueStage,
              durationMs: Math.round(performance.now() - playbackStartedAt),
            });
            if (auditAfterFirstAudio && !auditStarted) {
              auditStarted = true;
              await writeAudit();
            }
          } catch (error) {
            if (auditAfterFirstAudio && !auditStarted) {
              auditStarted = true;
              try {
                await writeAudit();
              } catch (auditError) {
                console.error(JSON.stringify({
                  event: 'voice_reply_audit_write_failed_after_playback_error',
                  callId,
                  dialogueStage: audit.dialogueStage,
                  message: auditError instanceof Error ? auditError.message : 'unknown error',
                }));
              }
            }
            throw error;
          } finally {
            aiSpeaking = false;
            aiReplyActive = false;
            activeReplyText = '';
            if (briefInterruptionPromptPending) {
              briefInterruptionPromptPending = false;
              deferredTranscriptWhileAiSpeaking = undefined;
              setTimeout(() => {
                promptAfterBriefInterruption();
              }, 0);
            } else {
              processDeferredTranscript();
            }
          }
          if (closeAfter) {
            callHangupReason = callHangupReason || response.call_status;
            await finishCallAfterSpeech(
              async () => {},
              () => hangupPlivoCall(prisma, callId, context.tenantId, response.call_status),
              () => {
                sarvam.close();
                ttsSession.close();
                if (plivo.readyState === WebSocket.OPEN) {
                  plivo.close(1000, response.call_status);
                }
              },
            );
          }
        });
        replyQueue = queuedReply;
        void queuedReply.catch((error: unknown) => {
          console.error(JSON.stringify({ event: 'voice_reply_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
          plivo.close(1011, 'Voice response failed');
        });
        return queuedReply;
      };

      function armSilenceTimer(
        activityGeneration: number,
        expectedStage: ConversationStage,
        timeoutMs = silenceTimeoutMs,
      ) {
        if (
          activityGeneration !== speechActivityGeneration
          || currentStage !== expectedStage
          || endRequested
        ) {
          return;
        }
        const timerGeneration = ++silenceTimerGeneration;
        clearSilenceTimer();
        silenceTimer = setTimeout(() => {
          silenceTimer = undefined;
          if (
            timerGeneration !== silenceTimerGeneration
            || activityGeneration !== speechActivityGeneration
            || currentStage !== expectedStage
            || endRequested
          ) {
            return;
          }

          if (vadSpeechSeen && vadSpeechStartedAt > vadSpeechEndedAt) {
            logStreamTiming('call_silence_timeout_deferred_for_speech', {
              dialogueStage: expectedStage,
            });
            armSilenceTimer(activityGeneration, expectedStage, timeoutMs);
            return;
          }

          if (silenceRetryTracker.onSilence() === 'remind') {
            const response: StructuredAiResponse = {
              speech_text: unclearSpeech(context.language),
              intent: 'UNCLEAR_RESPONSE',
              payment_date: null,
              payment_reason: paymentReason,
              call_status: 'CONVERSATION_COMPLETED',
              next_action: 'wait',
              requires_followup: false,
            };
            void persistWorkflow(currentStage, response, false)
              .then(() => reply(response, ruleAudit('NO_RESPONSE_REMINDER', null)))
              .catch((error: unknown) => {
                console.error(JSON.stringify({
                  event: 'no_response_reminder_failed',
                  callId,
                  message: error instanceof Error ? error.message : 'unknown error',
                }));
                plivo.close(1011, 'No-response reminder failed');
              });
            return;
          }

          const response: StructuredAiResponse = {
            speech_text: noResponseFarewell(context.language),
            intent: 'NO_RESPONSE',
            payment_date: null,
            payment_reason: paymentReason,
            call_status: 'NO_RESPONSE',
            next_action: 'end_call',
            requires_followup: true,
          }
          currentStage = 'COMPLETED';
          endRequested = true;
          callHangupReason = callHangupReason || response.call_status;
          requiresFollowup = true;
          followUpReason = 'Customer did not respond.';
          silenceTimerGeneration += 1;
          void persistWorkflow(currentStage, response, true, CallOutcome.NO_RESPONSE)
            .then(() => reply(response, ruleAudit('NO_RESPONSE', null), true))
            .catch((error: unknown) => {
              console.error(JSON.stringify({
                event: 'no_response_persistence_failed',
                callId,
                message: error instanceof Error ? error.message : 'unknown error',
              }));
              plivo.close(1011, 'Call outcome could not be saved');
            });
        }, timeoutMs);
      };

      const requestReply = async (
        customerText: string,
        intentHint?: StructuredAiResponse['intent'],
        preparedResponse?: StructuredAiResponse,
        preparedAudio?: Buffer,
        sttTelemetry?: { confidence?: number; languageCode?: string; timestamp: string },
        suppressSilenceTimer = false,
        levelSignal?: TranscriptLevelSignal,
      ) => {
        const activeLikelyBackground = backgroundSignalMode === 'active'
          && levelSignal?.levelClass === 'likely_background';
        const shouldSuppressSilenceTimer = suppressSilenceTimer || activeLikelyBackground;
        const confirmsPendingDate = pendingDateConfirmation !== null
          && isClearAffirmativeConfirmation(customerText);
        const stateBefore = currentStage;
        const isGreetingReply = intentHint === 'GREETING' && preparedResponse !== undefined;
        const greetingPreparationStartedAt = performance.now();
        if (isGreetingReply) {
          logStreamTiming('call_greeting_reply_preparation_started');
        }
        const activityGeneration = speechActivityGeneration;
        const logTurn = (
          response: StructuredAiResponse,
          fallbackUsed: boolean,
          llmTelemetry?: LlmAttemptTelemetry,
        ) => {
          console.info(JSON.stringify({
            event: 'voice_turn',
            callId,
            timestamp: new Date().toISOString(),
            sttText: redactPhoneNumbers(customerText),
            sttConfidence: sttTelemetry?.confidence ?? null,
            sttLanguageCode: sttTelemetry?.languageCode ?? null,
            sttTimestamp: sttTelemetry?.timestamp ?? null,
            ...levelLogFields(levelSignal),
            ttsPlaying: aiSpeaking,
            llmRequestId: llmTelemetry?.requestId ?? null,
            finishReason: llmTelemetry?.finishReason ?? null,
            rawContentLength: llmTelemetry?.rawContentLength ?? 0,
            fallbackUsed,
            historyLength: conversationMessages.length,
            dialogueStateBefore: stateBefore,
            dialogueStateAfter: currentStage,
            hangupReason: callHangupReason || null,
            intent: response.intent,
          }));
        };

        if (!activeLikelyBackground && isWrongRecipientResponse(customerText)) {
          currentStage = 'COMPLETED';
          endRequested = true;
          callHangupReason = 'wrong_recipient';
          requiresFollowup = true;
          followUpReason = 'Recipient reported a wrong number or person.';
          const response: StructuredAiResponse = {
            speech_text: politeFarewell(context.language),
            intent: 'OTHER',
            payment_date: null,
            payment_reason: paymentReason,
            call_status: 'CALL_DISCONNECTED',
            next_action: 'end_call',
            requires_followup: true,
          };
          clearSilenceTimer();
          await persistWorkflow(currentStage, response, true);
          logTurn(response, false);
          await reply(response, ruleAudit('WRONG_RECIPIENT', customerText), true);
          return;
        }

        const callDate = new Date();
        const callTimeZone = context.language === 'Marathi' ? 'Asia/Kolkata' : timeZone;
        const dateContext = buildPaymentCallDateContext(
          context.dueDate,
          callDate,
          callTimeZone,
          extensionLimit,
        );
        let promptContext: Parameters<typeof buildSystemPrompt>[0] | undefined;
        let prompt: string | undefined;
        if (preparedResponse) {
          logStreamTiming('call_greeting_prompt_skipped', {
            reason: 'prepared_response_does_not_need_model_prompt',
          });
        } else {
          const promptBuildStartedAt = performance.now();
          promptContext = {
            businessName: context.businessName,
            businessNameSpoken: context.businessName,
            customerNameMarathi: context.customerName,
            customerData: customerData(context),
            knowledgeBase: context.script,
            language: context.language,
            dueDate: dateContext.dueDate,
            daysOverdue: dateContext.daysOverdue,
            paymentDescription: context.purchaseDescription,
            businessContact: null,
            todayDate: dateContext.todayDate,
            todayWeekday: dateContext.todayWeekday,
            latestAllowedDate: dateContext.latestAllowedDate,
            currentDate: JSON.stringify({
              iso: callDate.toISOString(),
              timeZone: callTimeZone,
            }),
            paymentExtensionLimit: extensionLimit,
            flowStage: currentStage,
            previousIntent,
            ...(backgroundSignalMode === 'active'
              ? { audioLevelHint: levelSignal?.levelClass ?? 'unknown' }
              : {}),
          };
          prompt = buildSystemPrompt(promptContext);
          logStreamTiming('voice_prompt_build_completed', {
            durationMs: Math.round(performance.now() - promptBuildStartedAt),
          });
        }
        let modelResponse: StructuredAiResponse | null = preparedResponse ?? null;
        let llmTelemetry: LlmAttemptTelemetry | undefined;
        const modelAttempts: LlmAttemptTelemetry[] = [];
        let requestMessages: ChatMessage[] | undefined;
        let requestConfig: ChatRequestConfig | undefined;
        let generationError: string | undefined;
        if (!modelResponse) {
          if (!prompt || !promptContext) {
            throw new Error('Model prompt context was not prepared');
          }
          requestMessages = buildModelMessages(prompt, conversationMessages, customerText);
          const generationStartedAt = performance.now();
          const sttFinalTimestamp = sttTelemetry?.timestamp
            ? Date.parse(sttTelemetry.timestamp)
            : Number.NaN;
          logStreamTiming('voice_llm_generation_started', {
            dialogueStage: currentStage,
            inputCharacters: customerText.length,
            sttToLlmStartMs: Number.isFinite(sttFinalTimestamp)
              ? Math.max(0, Date.now() - sttFinalTimestamp)
              : null,
          });
          try {
            modelResponse = await generateReply(
              requestMessages,
              callId,
              (telemetry) => {
                llmTelemetry = telemetry;
                modelAttempts.push(telemetry);
              },
              (config) => {
                requestConfig = config;
              },
            );
            logStreamTiming('voice_llm_generation_completed', {
              dialogueStage: currentStage,
              durationMs: Math.round(performance.now() - generationStartedAt),
              fallbackUsed: modelResponse === null,
            });
          } catch (error) {
            generationError = error instanceof Error ? error.message : 'unknown error';
            logStreamTiming('voice_llm_generation_failed', {
              dialogueStage: currentStage,
              durationMs: Math.round(performance.now() - generationStartedAt),
            });
            console.error(JSON.stringify({
              event: 'voice_model_generation_failed',
              callId,
              message: generationError,
            }));
          }
        }
        const fallbackUsed = modelResponse === null;
        const safeModelResponse = modelResponse ?? fallbackStructuredResponse(context);
        if (intentHint) safeModelResponse.intent = intentHint;
        const requiresPaymentDateConfirmation = backgroundSignalMode === 'active'
          && pendingDateConfirmation === null
          && safeModelResponse.intent === 'PAYMENT_COMMITMENT'
          && safeModelResponse.payment_date !== null
          && (
            levelSignal?.levelClass === 'likely_background'
            || (sttTelemetry?.confidence !== undefined && sttTelemetry.confidence < 0.6)
          );
        const result = applyConversationTurn(
          currentStage,
          customerText,
          safeModelResponse,
          callDate,
          callTimeZone,
          extensionLimit,
          paymentReason,
          dateContext.latestAllowedDate,
          previousIntent,
          {
            requirePaymentDateConfirmation: requiresPaymentDateConfirmation,
            pendingPaymentDate: pendingDateConfirmation,
            confirmPendingPaymentDate: confirmsPendingDate,
            paymentDateConfirmationSpeech: (date) => paymentDateReadback(context.language, date),
            paymentDateRetrySpeech: paymentDateRetryPrompt(context.language),
          },
        );
        if (result.confirmationRequiredDate) {
          pendingDateConfirmation = result.confirmationRequiredDate;
        } else if (pendingDateConfirmation !== null) {
          pendingDateConfirmation = null;
        }
        const previousAssistant = conversationMessages
          .slice(0, -1)
          .reverse()
          .find((message) => message.role === 'assistant');
        const repeatedSpeech = !result.completed
          && previousAssistant?.content.trim().replace(/\s+/g, ' ').toLowerCase()
            === result.response.speech_text.trim().replace(/\s+/g, ' ').toLowerCase();
        const productive = result.completed
          || result.promisedPaymentDate !== null
          || (result.stage !== stateBefore && !repeatedSpeech);
        if (
          safeModelResponse.intent !== 'UNCLEAR_RESPONSE'
          && safeModelResponse.intent !== 'OTHER'
          && (levelSignal?.levelClass === 'normal' || levelSignal?.levelClass === 'unknown')
          && levelSignal.levelDb !== null
          && levelSignal.levelDb !== undefined
        ) {
          levelTracker.recordCustomerUtterance(levelSignal.levelDb);
        }
        unproductiveTurns = advanceUnproductiveTurns(
          unproductiveTurns,
          productive,
          isGreetingReply || result.confirmationRequiredDate !== undefined,
        );
        if (result.confirmationRequiredDate === undefined) {
          if (activeLikelyBackground && !productive) {
            consecutiveLikelyBackgroundTurns += 1;
          } else if (productive || levelSignal?.levelClass !== 'likely_background') {
            consecutiveLikelyBackgroundTurns = 0;
          }
        }
        let response = repeatedSpeech
          ? {
              ...result.response,
              speech_text: unclearSpeech(context.language),
              intent: 'UNCLEAR_RESPONSE' as const,
              next_action: 'wait' as const,
            }
          : result.response;
        if (
          activeLikelyBackground
          && !productive
          && consecutiveLikelyBackgroundTurns >= 2
          && !noisyLinePrompted
        ) {
          response = { ...response, speech_text: noisyLinePrompt(context.language) };
          noisyLinePrompted = true;
        }
        let completed = result.completed;
        if (!completed && unproductiveTurns >= MAX_UNPRODUCTIVE_TURNS) {
          response = {
            ...result.response,
            speech_text: politeFarewell(context.language),
            call_status: 'CONVERSATION_COMPLETED',
            next_action: 'end_call',
            requires_followup: true,
          };
          currentStage = 'COMPLETED';
          requiresFollowup = true;
          followUpReason = 'Unable to establish a payment plan after three unproductive turns.';
          completed = true;
        } else {
          currentStage = result.stage;
          promisedPaymentDate = result.promisedPaymentDate ?? promisedPaymentDate;
          paymentReason = result.paymentReason;
          requiresFollowup = result.requiresFollowup;
          followUpReason = result.followUpReason;
          paymentClaimedPaid = result.paymentClaimedPaid;
        }
        const audit: CallAiTurnAudit = {
          source: preparedResponse
            ? CallAiTurnSource.PREPARED
            : fallbackUsed
              ? CallAiTurnSource.FALLBACK
              : CallAiTurnSource.MODEL,
          dialogueStage: stateBefore,
          customerInput: customerText || null,
          ...(requestMessages
            ? {
                promptContext,
                systemPrompt: prompt,
                requestMessages,
                requestConfig,
                modelName: requestConfig?.model,
                modelAttempts,
              }
            : {}),
          structuredResponse: modelResponse,
          generationError,
          fallbackUsed,
        };
        if (isGreetingReply) {
          logStreamTiming('call_greeting_reply_preparation_completed', {
            durationMs: Math.round(performance.now() - greetingPreparationStartedAt),
          });
        }
        if (completed) {
          endRequested = true;
          callHangupReason = callHangupReason || response.call_status;
        }
        const workflowWriteStartedAt = performance.now();
        if (isGreetingReply) {
          logStreamTiming('call_greeting_workflow_write_started');
        }
        const workflowWrite = persistWorkflow(currentStage, response, completed).then(
          () => {
            if (isGreetingReply) {
              logStreamTiming('call_greeting_workflow_write_completed', {
                durationMs: Math.round(performance.now() - workflowWriteStartedAt),
              });
            }
            return { failed: false as const };
          },
          (error: unknown) => {
            if (isGreetingReply) {
              logStreamTiming('call_greeting_workflow_write_failed', {
                durationMs: Math.round(performance.now() - workflowWriteStartedAt),
              });
            }
            return { failed: true as const, error };
          },
        );
        if (!activeLikelyBackground) clearSilenceTimer();
        if (isGreetingReply) {
          logTurn(response, fallbackUsed, llmTelemetry);
          const playback = reply(
            response,
            audit,
            completed,
            preparedAudio,
            true,
            !shouldSuppressSilenceTimer,
          );
          const [, workflowResult] = await Promise.all([playback, workflowWrite]);
          if (workflowResult.failed) throw workflowResult.error;
        } else {
          const workflowResult = await workflowWrite;
          if (workflowResult.failed) throw workflowResult.error;
          logTurn(response, fallbackUsed, llmTelemetry);
          await reply(response, audit, completed, preparedAudio, false, !shouldSuppressSilenceTimer);
        }
        if (!completed && response.next_action === 'wait' && !shouldSuppressSilenceTimer) {
          armSilenceTimer(activityGeneration, currentStage);
        }
      };

      let clarificationAsked = false;
      const handleTranscript = (
        text: string,
        confidence?: number,
        languageCode?: string,
        timestamp = new Date().toISOString(),
        speechDurationMs?: number,
        levelSignal?: TranscriptLevelSignal,
      ) => {
        const normalizedText = text.trim().replace(/\s+/g, ' ').toLowerCase();
        const now = Date.now();
        const dialogueStateBefore = currentStage;
        const transcriptTimestamp = Date.parse(timestamp);
        logStreamTiming('voice_stt_transcript_ready', {
          characterCount: text.length,
          confidence: confidence ?? null,
          languageCode: languageCode ?? null,
          speechDurationMs: speechDurationMs ?? null,
          delaySinceTranscriptMs: Number.isFinite(transcriptTimestamp)
            ? Math.max(0, now - transcriptTimestamp)
            : null,
        });
        console.info(JSON.stringify({
          event: 'voice_stt_final',
          callId,
          text: redactPhoneNumbers(text),
          timestamp,
          confidence: confidence ?? null,
          languageCode: languageCode ?? null,
          ttsPlaying: aiSpeaking,
          ...levelLogFields(levelSignal),
        }));
        if (
          endRequested
          || currentStage === 'COMPLETED'
          || aiSpeaking
          || turnLocked
          || (normalizedText === lastProcessedTranscript && now - lastProcessedTranscriptAt < 1500)
        ) {
          return;
        }
        const activeLikelyBackground = backgroundSignalMode === 'active'
          && levelSignal?.levelClass === 'likely_background';
        if (!activeLikelyBackground) {
          silenceRetryTracker.onSpeech();
          speechActivityGeneration += 1;
          silenceTimerGeneration += 1;
          clearSilenceTimer();
        }
        if (
          (speechDurationMs !== undefined && speechDurationMs < 350)
          || !isTranscriptAcceptable(text, confidence, languageCode)
        ) {
          console.info(JSON.stringify({
            event: 'voice_stt_filtered',
            callId,
            text: redactPhoneNumbers(text),
            timestamp,
            confidence: confidence ?? null,
            languageCode: languageCode ?? null,
            ...levelLogFields(levelSignal),
            reason: speechDurationMs !== undefined && speechDurationMs < 350
              ? 'speech_too_short'
              : 'low_confidence_short_or_wrong_language',
          }));
          unproductiveTurns = advanceUnproductiveTurns(unproductiveTurns, false);
          if (activeLikelyBackground) {
            consecutiveLikelyBackgroundTurns += 1;
          } else {
            consecutiveLikelyBackgroundTurns = 0;
          }
          const requestNoisyLinePrompt = activeLikelyBackground
            && consecutiveLikelyBackgroundTurns >= 2
            && !noisyLinePrompted;
          if (
            clarificationAsked
            && unproductiveTurns < MAX_UNPRODUCTIVE_TURNS
            && !requestNoisyLinePrompt
          ) return;
          clarificationAsked = true;
          const completed = unproductiveTurns >= MAX_UNPRODUCTIVE_TURNS;
          const response: StructuredAiResponse = {
            speech_text: completed
              ? politeFarewell(context.language)
              : requestNoisyLinePrompt
                ? noisyLinePrompt(context.language)
                : unclearSpeech(context.language),
            intent: 'UNCLEAR_RESPONSE',
            payment_date: null,
            payment_reason: paymentReason,
            call_status: 'CONVERSATION_COMPLETED',
            next_action: completed ? 'end_call' : 'wait',
            requires_followup: completed,
          };
          if (requestNoisyLinePrompt) noisyLinePrompted = true;
          if (completed) {
            endRequested = true;
            currentStage = 'COMPLETED';
            callHangupReason = callHangupReason || response.call_status;
            requiresFollowup = true;
            followUpReason = 'Unable to understand the customer after three unproductive turns.';
          }
          console.info(JSON.stringify({
            event: 'voice_turn',
            callId,
            timestamp,
            sttText: redactPhoneNumbers(text),
            sttConfidence: confidence ?? null,
            sttLanguageCode: languageCode ?? null,
            sttTimestamp: timestamp,
            ...levelLogFields(levelSignal),
            ttsPlaying: aiSpeaking,
            llmRequestId: null,
            finishReason: null,
            rawContentLength: 0,
            fallbackUsed: false,
            historyLength: conversationMessages.length,
            dialogueStateBefore,
            dialogueStateAfter: currentStage,
            hangupReason: completed ? callHangupReason : null,
          }));
          turnLocked = true;
          void persistWorkflow(currentStage, response, completed)
            .then(async () => {
              await reply(
                response,
                ruleAudit('UNCLEAR_RESPONSE', text),
                completed,
                undefined,
                false,
                !activeLikelyBackground,
              );
              if (!completed && !activeLikelyBackground) {
                armSilenceTimer(speechActivityGeneration, currentStage);
              }
            })
            .catch((error: unknown) => {
              console.error(JSON.stringify({
                event: 'voice_clarification_failed',
                callId,
                message: error instanceof Error ? error.message : 'unknown error',
              }));
              plivo.close(1011, 'Voice clarification failed');
            })
            .finally(() => {
              turnLocked = false;
            });
          return;
        }

        clarificationAsked = false;
        const customerText = text.slice(0, 1000);
        lastProcessedTranscript = normalizedText;
        lastProcessedTranscriptAt = now;
        if (isOptOut(customerText)) {
          endRequested = true;
          currentStage = 'COMPLETED';
          if (streamSid && plivo.readyState === WebSocket.OPEN) {
            plivo.send(JSON.stringify({ event: 'clearAudio', streamId: streamSid }));
          }
          void Promise.all([
            prisma.customer.updateMany({
              where: { id: context.customerId, tenantId: context.tenantId },
              data: {
                consentStatus: 'OPTED_OUT',
                consentRecordedAt: null,
                consentSource: 'Automated call opt-out',
                optedOutAt: new Date(),
              },
            }),
            prisma.call.updateMany({
              where: { id: callId, tenantId: context.tenantId },
              data: { outcome: 'OPTED_OUT' },
            }),
          ]).catch((error: unknown) => {
            console.error(JSON.stringify({
              event: 'call_opt_out_persistence_failed',
              callId,
              message: error instanceof Error ? error.message : 'unknown error',
            }));
            plivo.close(1011, 'Opt-out could not be saved');
          });
          const response: StructuredAiResponse = {
            speech_text: optOutFarewell(context.language),
            intent: 'UNCLEAR_RESPONSE',
            payment_date: null,
            payment_reason: null,
            call_status: 'CONVERSATION_COMPLETED',
            next_action: 'end_call',
            requires_followup: false,
          };
          callHangupReason = callHangupReason || response.call_status;
          turnLocked = true;
          void persistWorkflow(currentStage, response, true)
            .then(() => reply(response, ruleAudit('OPT_OUT', customerText), true))
            .catch((error: unknown) => {
              console.error(JSON.stringify({
                event: 'call_opt_out_hangup_failed',
                callId,
                message: error instanceof Error ? error.message : 'unknown error',
              }));
              plivo.close(1011, 'Opt-out farewell failed');
            })
            .finally(() => {
              turnLocked = false;
            });
          return;
        }

        conversationMessages.push({ role: 'user', content: customerText });
        turnLocked = true;
        void requestReply(customerText, undefined, undefined, undefined, {
          confidence,
          languageCode,
          timestamp,
        }, activeLikelyBackground, levelSignal)
          .catch((error: unknown) => {
            console.error(JSON.stringify({
              event: 'voice_reply_failed',
              callId,
              message: error instanceof Error ? error.message : 'unknown error',
            }));
            plivo.close(1011, 'Voice response failed');
          })
          .finally(() => {
            turnLocked = false;
          });
      };

      let startGreeting = () => {};
      const dispatchTranscript = (transcript: {
        text: string;
        confidence?: number;
        languageCode?: string;
        timestamp: string;
        speechDurationMs?: number;
        levelSignal?: TranscriptLevelSignal;
      }) => {
        if (interruptedSpeechTracker.shouldIgnoreTranscript()) return;
        if (interruptedSpeechTracker.shouldDeferTranscript() || aiSpeaking || aiReplyActive) {
          deferredTranscriptWhileAiSpeaking = deferredTranscriptWhileAiSpeaking
            ? {
                ...deferredTranscriptWhileAiSpeaking,
                text: mergeTranscriptFragments(deferredTranscriptWhileAiSpeaking.text, transcript.text),
                confidence: transcript.confidence === undefined
                  ? deferredTranscriptWhileAiSpeaking.confidence
                  : deferredTranscriptWhileAiSpeaking.confidence === undefined
                    ? transcript.confidence
                    : Math.min(deferredTranscriptWhileAiSpeaking.confidence, transcript.confidence),
                languageCode: transcript.languageCode ?? deferredTranscriptWhileAiSpeaking.languageCode,
                timestamp: transcript.timestamp,
                speechDurationMs: transcript.speechDurationMs === undefined
                  ? deferredTranscriptWhileAiSpeaking.speechDurationMs
                  : (deferredTranscriptWhileAiSpeaking.speechDurationMs ?? 0) + transcript.speechDurationMs,
                levelSignal: transcript.levelSignal ?? deferredTranscriptWhileAiSpeaking.levelSignal,
              }
            : transcript;
          return;
        }

        if (deferredTranscriptWhileAiSpeaking) {
          const deferredTranscript = deferredTranscriptWhileAiSpeaking;
          deferredTranscriptWhileAiSpeaking = undefined;
          transcript = {
            ...transcript,
            text: mergeTranscriptFragments(deferredTranscript.text, transcript.text),
            confidence: transcript.confidence === undefined
              ? deferredTranscript.confidence
              : deferredTranscript.confidence === undefined
                ? transcript.confidence
                : Math.min(deferredTranscript.confidence, transcript.confidence),
            languageCode: transcript.languageCode ?? deferredTranscript.languageCode,
            levelSignal: transcript.levelSignal ?? deferredTranscript.levelSignal,
          };
        }

        if (greetingTranscriptGate.shouldQueueTranscript) {
          if (isGreetingOnlyTranscript(transcript.text)) {
            console.info(JSON.stringify({
              event: 'voice_greeting_transcript_ignored',
              callId,
              timestamp: transcript.timestamp,
              reason: 'greeting_only',
            }));
            return;
          }
          if (greetingTranscriptGate.enqueue(transcript)) {
            awaitingInitialGreetingTranscript = false;
            resolveInitialGreetingReply?.();
            if (!(vadSpeechSeen && vadSpeechStartedAt > vadSpeechEndedAt)) startGreeting();
          }
          return;
        }
        handleTranscript(
          transcript.text,
          transcript.confidence,
          transcript.languageCode,
          transcript.timestamp,
          transcript.speechDurationMs,
          transcript.levelSignal,
        );
      };

      processDeferredTranscript = () => {
        if (
          aiReplyActive
          || aiSpeaking
          || interruptedSpeechTracker.shouldDeferTranscript()
          || !deferredTranscriptWhileAiSpeaking
        ) return;
        const deferredTranscript = deferredTranscriptWhileAiSpeaking;
        deferredTranscriptWhileAiSpeaking = undefined;
        setTimeout(() => {
          if (!endRequested) dispatchTranscript(deferredTranscript);
        }, 0);
      };

      promptAfterBriefInterruption = () => {
        if (endRequested) return;
        const response: StructuredAiResponse = {
          speech_text: interruptionPrompt(context.language),
          intent: 'UNCLEAR_RESPONSE',
          payment_date: null,
          payment_reason: paymentReason,
          call_status: 'CONVERSATION_COMPLETED',
          next_action: 'wait',
          requires_followup: false,
        };
        void persistWorkflow(currentStage, response, false)
          .then(() => reply(response, ruleAudit('BRIEF_INTERRUPTION', null)))
          .catch((error: unknown) => {
            console.error(JSON.stringify({
              event: 'brief_interruption_prompt_failed',
              callId,
              message: error instanceof Error ? error.message : 'unknown error',
            }));
            plivo.close(1011, 'Interruption prompt failed');
          });
      };

      const considerBriefInterruptionTranscript = (transcript: {
        text: string;
        confidence?: number;
        languageCode?: string;
        timestamp: string;
        speechDurationMs?: number;
        levelSignal?: TranscriptLevelSignal;
      }) => {
        if (!awaitingBriefInterruptionTranscript) return;
        briefInterruptionTranscript = briefInterruptionTranscript
          ? {
              ...briefInterruptionTranscript,
              text: mergeTranscriptFragments(briefInterruptionTranscript.text, transcript.text),
              confidence: transcript.confidence === undefined
                ? briefInterruptionTranscript.confidence
                : briefInterruptionTranscript.confidence === undefined
                  ? transcript.confidence
                  : Math.min(briefInterruptionTranscript.confidence, transcript.confidence),
              languageCode: transcript.languageCode ?? briefInterruptionTranscript.languageCode,
              timestamp: transcript.timestamp,
              levelSignal: transcript.levelSignal ?? briefInterruptionTranscript.levelSignal,
            }
          : transcript;
        if (!isTranscriptAcceptable(
          briefInterruptionTranscript.text,
          briefInterruptionTranscript.confidence,
          briefInterruptionTranscript.languageCode,
        )) return;

        awaitingBriefInterruptionTranscript = false;
        briefInterruptionTranscript = undefined;
        if (greetingTranscriptGate.isPlaying) skipGreetingFollowUp = true;
        briefInterruptionPromptPending = true;
        logStreamTiming('voice_brief_interruption_transcript_accepted');
        if (!aiReplyActive) {
          briefInterruptionPromptPending = false;
          promptAfterBriefInterruption();
        }
      };

      const transcriptBuffer = new TranscriptTurnBuffer((text) => {
        const confidence = pendingTranscriptConfidence;
        const languageCode = pendingTranscriptLanguage;
        const timestamp = pendingTranscriptTimestamp || new Date().toISOString();
        const speechIsActive = vadSpeechSeen && vadSpeechStartedAt > vadSpeechEndedAt;
        const speechDurationMs = vadSpeechSeen && vadSpeechEndedAt > vadSpeechStartedAt
          ? vadSpeechEndedAt - vadSpeechStartedAt
          : undefined;
        const utteranceMeasurement = vadSpeechSeen && vadSpeechStartedAt > 0 && vadSpeechEndedAt >= vadSpeechStartedAt
          ? levelTracker.utteranceLevel(vadSpeechStartedAt, vadSpeechEndedAt)
          : { levelDb: null, snrDb: null, frames: 0 };
        const relativeDb = utteranceMeasurement.levelDb === null
          ? null
          : levelTracker.relativeDb(utteranceMeasurement.levelDb);
        const levelSignal: TranscriptLevelSignal = {
          levelDb: utteranceMeasurement.levelDb,
          snrDb: utteranceMeasurement.snrDb,
          relativeDb,
          levelClass: classifyLevel({
            levelDb: utteranceMeasurement.levelDb,
            snrDb: utteranceMeasurement.snrDb,
            relativeDb,
          }),
          noiseFloorDb: levelTracker.noiseFloorDb,
        };
        pendingTranscriptConfidence = undefined;
        pendingTranscriptLanguage = undefined;
        pendingTranscriptTimestamp = '';
        if (!speechIsActive) {
          vadSpeechSeen = false;
          vadSpeechStartedAt = 0;
          vadSpeechEndedAt = 0;
        }
        const transcript = { text, confidence, languageCode, timestamp, speechDurationMs, levelSignal };
        if (awaitingBriefInterruptionTranscript) {
          considerBriefInterruptionTranscript(transcript);
        } else {
          dispatchTranscript(transcript);
        }
      });

      startGreeting = () => {
        if (greetingTranscriptGate.hasStarted || streamStopped) return;
        const sttReady = sarvam.readyState === WebSocket.OPEN;
        if (!hasStarted || !sttReady) {
          const waitState = !hasStarted && !sttReady
            ? 'plivo_start_and_stt'
            : !hasStarted
              ? 'plivo_start'
              : 'stt';
          if (lastGreetingWaitState !== waitState) {
            lastGreetingWaitState = waitState;
            logStreamTiming('call_greeting_waiting_for', {
              dependency: waitState,
              plivoStarted: hasStarted,
              sttReady,
            });
          }
          return;
        }
        if (!greetingTranscriptGate.start()) return;
        awaitingInitialGreetingTranscript = !greetingTranscriptGate.hasPendingTranscript;
        const opening = openingMessages(context);
        const identityText = context.preparedGreeting?.identityText ?? opening.identity;
        const followUpText = context.preparedGreeting?.followUpText ?? opening.followUp;
        const identityAudio = context.preparedGreeting
          ? Buffer.from(context.preparedGreeting.identityAudioBase64, 'base64')
          : undefined;
        const followUpAudio = context.preparedGreeting
          ? Buffer.from(context.preparedGreeting.followUpAudioBase64, 'base64')
          : undefined;
        logStreamTiming('call_greeting_triggered', {
          audioSource: context.preparedGreeting ? 'prepared' : 'live_tts',
          trigger: 'stream_start',
        });
        let resolveReplySignal = () => {};
        const initialReply = new Promise<void>((resolve) => {
          resolveReplySignal = resolve;
        });
        resolveInitialGreetingReply = resolveReplySignal;
        if (greetingTranscriptGate.hasPendingTranscript) resolveReplySignal();
        const greetingResponse = (speechText: string): StructuredAiResponse => ({
          speech_text: speechText,
          intent: 'GREETING',
          payment_date: null,
          payment_reason: null,
          call_status: 'CONVERSATION_COMPLETED',
          next_action: 'wait',
          requires_followup: false,
        });
        const waitForActiveSpeechEnd = async () => {
          if (!vadSpeechSeen || vadSpeechStartedAt <= vadSpeechEndedAt) return;
          await new Promise<void>((resolve) => {
            resolveSpeechEnd = resolve;
          });
        };
        void (async () => {
          await requestReply(
            '',
            'GREETING',
            greetingResponse(identityText),
            identityAudio,
            undefined,
            true,
          );
          clearSilenceTimer();
          if (!greetingTranscriptGate.hasPendingTranscript) {
            await Promise.race([
              initialReply,
              new Promise<void>((resolve) => setTimeout(resolve, GREETING_RESPONSE_PAUSE_MS)),
            ]);
            await waitForActiveSpeechEnd();
            transcriptBuffer.flush();
          }
          if (!greetingTranscriptGate.hasPendingTranscript && followUpText && !skipGreetingFollowUp) {
            await requestReply('', 'GREETING', greetingResponse(followUpText), followUpAudio);
          } else if (!greetingTranscriptGate.hasPendingTranscript) {
            armSilenceTimer(speechActivityGeneration, currentStage);
          }
          resolveInitialGreetingReply = undefined;
          transcriptBuffer.flush();
          const pendingTranscript = greetingTranscriptGate.complete();
          if (pendingTranscript) {
            handleTranscript(
              pendingTranscript.text,
              pendingTranscript.confidence,
              pendingTranscript.languageCode,
              pendingTranscript.timestamp,
              pendingTranscript.speechDurationMs,
              pendingTranscript.levelSignal,
            );
          }
        })().catch((error: unknown) => {
          console.error(JSON.stringify({
            event: 'voice_greeting_failed',
            callId,
            message: error instanceof Error ? error.message : 'unknown error',
          }));
          plivo.close(1011, 'Voice greeting failed');
        });
      };

      let persistAudioDump = async () => {};
      const finalizeCall = async (
        fallbackOutcome?: Parameters<typeof finalizeCallOutcome>[1]['fallbackOutcome'],
      ) => {
        if (!finalizePromise) {
          finalizePromise = replyQueue.catch(() => undefined).then(async () => {
            await persistAudioDump();
            return finalizeCallOutcome(prisma, {
              callId,
              tenantId: context.tenantId,
              customerId: context.customerId,
              messages: conversationMessages,
              fallbackOutcome,
              workflowOutcome: {
                conversationStage: currentStage,
                promisedPaymentDate,
                paymentReason,
                paymentClaimedPaid,
                requiresFollowup,
                followUpReason,
              },
            });
          }).catch((error: unknown) => {
            console.error(JSON.stringify({
              event: 'call_outcome_persistence_failed',
              callId,
              message: error instanceof Error ? error.message : 'unknown error',
            }));
            });
        }
        return finalizePromise;
      };

      let providerFailureHandled = false;
      let callHangupReason = '';
      let finalFallbackOutcome: Parameters<typeof finalizeCallOutcome>[1]['fallbackOutcome'];
      const saveAudioDump = async () => {
        if (process.env.SARVAM_STT_DUMP_AUDIO !== 'true' || audioDump.length === 0) return;
        const directory = path.resolve(process.env.SARVAM_STT_AUDIO_DUMP_DIR ?? 'audio-dumps');
        await mkdir(directory, { recursive: true });
        const safeCallId = callId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const filePath = path.join(directory, `${safeCallId}.wav`);
        await writeFile(
          filePath,
          pcm16ToWav(Buffer.concat(audioDump), SARVAM_STT_SAMPLE_RATE),
        );
        console.info(JSON.stringify({ event: 'stt_audio_dump_written', callId, filePath }));
      };
      persistAudioDump = saveAudioDump;
      const failProvider = async (reason: string, message: string) => {
        if (providerFailureHandled || endRequested) return;
        providerFailureHandled = true;
        endRequested = true;
        turnLocked = true;
        currentStage = 'COMPLETED';
        callHangupReason = `provider_failure:${reason}`;
        finalFallbackOutcome = 'PROVIDER_FAILED';
        clearSilenceTimer();
        transcriptBuffer.clear();
        console.error(JSON.stringify({
          event: 'sarvam_provider_failure',
          callId,
          reason,
          message,
        }));
        const response: StructuredAiResponse = {
          speech_text: providerFailureApology(context.language),
          intent: 'UNCLEAR_RESPONSE',
          payment_date: null,
          payment_reason: paymentReason,
          call_status: 'CALL_DISCONNECTED',
          next_action: 'end_call',
          requires_followup: true,
        };
        requiresFollowup = true;
        followUpReason = 'Speech provider failed during the call.';
        try {
          await persistWorkflow(currentStage, response, true, CallOutcome.PROVIDER_FAILED);
          await reply(response, ruleAudit('PROVIDER_FAILED', null), true);
        } catch (error) {
          console.error(JSON.stringify({
            event: 'provider_failure_apology_failed',
            callId,
            message: error instanceof Error ? error.message : 'unknown error',
          }));
          if (plivo.readyState === WebSocket.OPEN) {
            plivo.close(1011, 'Speech provider failed');
          }
        }
      };

      const dispatchSttBatch = (pcm16k: Buffer) => {
        if (!pcm16k.length) return;
        const wavAudio = pcm16ToWav(pcm16k, SARVAM_STT_SAMPLE_RATE).toString('base64');
        const pcmAudio = pcm16k.toString('base64');
        if (sarvam.readyState === WebSocket.OPEN) {
          sarvam.transcribe(wavAudio, pcmAudio);
        } else if (audioQueue.length < 20) {
          audioQueue.push({ wavAudio, pcmAudio });
        } else {
          console.error(JSON.stringify({ event: 'sarvam_audio_queue_full', callId }));
          plivo.close(1013, 'Speech recognition is overloaded');
        }
      };
      const sendAudioToStt = (pcm16k: Buffer, flush = false) => {
        if (process.env.SARVAM_STT_DUMP_AUDIO === 'true' && pcm16k.length) {
          audioDump.push(Buffer.from(pcm16k));
        }
        for (const batch of sttAudioBatcher.add(pcm16k)) dispatchSttBatch(batch);
        if (flush) {
          const remainder = sttAudioBatcher.flush();
          if (remainder) dispatchSttBatch(remainder);
        }
      };

      sarvam.onOpen(() => {
        for (const audio of audioQueue.splice(0)) {
          sarvam.transcribe(audio.wavAudio, audio.pcmAudio);
        }
        startGreeting();
      });

      sarvam.onMessage((event) => {
        const data = event.data;
        if (
          event.type === 'events'
          && data
          && 'signal_type' in data
          && data.signal_type === 'START_SPEECH'
        ) {
          vadSpeechSeen = true;
          vadSpeechStartedAt = Date.now();
          vadSpeechEndedAt = 0;
          awaitingBriefInterruptionTranscript = false;
          briefInterruptionTranscript = undefined;
          interruptedSpeechTracker.onSpeechStarted(aiSpeaking || aiReplyActive);
          bargeInDetector.speechStarted(aiSpeaking);
          logStreamTiming('sarvam_speech_started');
        } else if (
          event.type === 'events'
          && data
          && 'signal_type' in data
          && data.signal_type === 'END_SPEECH'
        ) {
          vadSpeechEndedAt = Date.now();
          const speechDurationMs = Math.max(0, vadSpeechEndedAt - vadSpeechStartedAt);
          const briefInterruption = interruptedSpeechTracker.onSpeechEnded(speechDurationMs);
          bargeInDetector.speechEnded();
          resolveSpeechEnd?.();
          resolveSpeechEnd = undefined;
          logStreamTiming('sarvam_speech_ended', {
            speechDurationMs,
          });
          if (briefInterruption) {
            awaitingBriefInterruptionTranscript = true;
            briefInterruptionTranscript = undefined;
            const deferredTranscript = deferredTranscriptWhileAiSpeaking;
            deferredTranscriptWhileAiSpeaking = undefined;
            if (deferredTranscript) considerBriefInterruptionTranscript(deferredTranscript);
            transcriptBuffer.flush();
          } else {
            transcriptBuffer.flush();
            if (!aiReplyActive) processDeferredTranscript();
          }
          if (!greetingTranscriptGate.hasStarted) {
            awaitingInitialGreetingTranscript = !greetingTranscriptGate.hasPendingTranscript;
            startGreeting();
          }
        } else if (
          event.type === 'data'
          && data
          && 'transcript' in data
          && typeof data.transcript === 'string'
          && data.transcript.trim()
        ) {
          if (
            interruptedSpeechTracker.shouldIgnoreTranscript()
            && !awaitingBriefInterruptionTranscript
          ) {
            transcriptBuffer.clear();
            pendingTranscriptConfidence = undefined;
            pendingTranscriptLanguage = undefined;
            pendingTranscriptTimestamp = '';
            return;
          }
          const greetingTranscriptIsAllowed = greetingTranscriptGate.isPlaying
            && awaitingInitialGreetingTranscript;
          const transcriptIsEchoOrTooShort = aiSpeaking
            && !greetingTranscriptIsAllowed
            && isEchoLikeOrTooShortTranscript(data.transcript, activeReplyText);
          if (transcriptIsEchoOrTooShort || (turnLocked && !aiSpeaking) || endRequested) {
            transcriptBuffer.clear();
            console.info(JSON.stringify({
              event: 'voice_stt_ignored',
              callId,
              timestamp: new Date().toISOString(),
              ttsPlaying: aiSpeaking,
              reason: endRequested ? 'call_ending' : transcriptIsEchoOrTooShort ? 'ai_echo_or_noise' : 'ai_busy',
            }));
            return;
          }
          if (data.confidence !== undefined) {
            pendingTranscriptConfidence = pendingTranscriptConfidence === undefined
              ? data.confidence
              : Math.min(pendingTranscriptConfidence, data.confidence);
          }
          pendingTranscriptLanguage = data.language_code ?? pendingTranscriptLanguage;
          pendingTranscriptTimestamp = pendingTranscriptTimestamp || new Date().toISOString();
          transcriptBuffer.add(data.transcript.trim());
        } else if (
          event.type === 'error'
          && data
          && 'code' in data
          && 'error' in data
        ) {
          console.error(JSON.stringify({
            event: 'sarvam_stream_error',
            callId,
            code: data.code ?? 'unknown',
            message: data.error ?? 'unknown error',
          }));
          void failProvider(
            data.code ?? 'unknown',
            data.error ?? 'unknown error',
          );
        }
      });

      sarvam.onError((error) => {
        void failProvider('socket_error', error.message);
      });

      sarvam.onClose((code, reason) => {
        if (!endRequested && plivo.readyState === WebSocket.OPEN) {
          void failProvider(`socket_close_${code}`, reason);
        }
      });

      handleReadyPlivoMessage = (raw: RawData, receivedAt: number, bufferedMessageCount = 0) => {
        let event: PlivoEvent;
        try {
          event = parseJson<PlivoEvent>(raw);
        } catch {
          console.error(JSON.stringify({ event: 'plivo_stream_message_invalid', callId }));
          plivo.close(1003, 'Invalid stream event');
          return;
        }

        if (event.event === 'start') {
          streamSid = event.start?.streamId ?? '';
          if (!streamSid) {
            plivo.close(1008, 'Call stream ID is missing');
            return;
          }
          hasStarted = true;
          logStreamTiming('plivo_stream_start_received', {
            queuedForMs: Math.round(performance.now() - receivedAt),
            earlyMessagesBuffered: bufferedMessageCount,
          });
          void ttsSession.start().catch((error: unknown) => {
            logStreamTiming('sarvam_tts_preconnect_failed', {
              message: error instanceof Error ? error.message : 'unknown error',
            });
          });
          startGreeting();
        } else if (event.event === 'playedStream') {
          if (event.name && playbackCheckpoints.resolve(event.name, true)) {
            logStreamTiming('voice_reply_checkpoint_played', { checkpointName: event.name });
          }
        } else if (event.event === 'clearedAudio') {
          logStreamTiming('voice_reply_audio_cleared');
          aiSpeaking = false;
          resolvePendingPlayback(false);
        } else if (event.event === 'media' && event.media?.payload) {
          const mulaw = Buffer.from(event.media.payload, 'base64');
          const pcm8k = mulawToPcm(mulaw);
          levelTracker.pushFrame(
            Date.now(),
            frameDb(pcm8k),
            vadSpeechSeen && vadSpeechStartedAt > vadSpeechEndedAt,
            !aiSpeaking,
          );
          const pcm16k = resamplePcm16(
            pcm8k,
            PLIVO_SAMPLE_RATE,
            SARVAM_STT_SAMPLE_RATE,
          );
          sendAudioToStt(pcm16k);
        } else if (event.event === 'stop') {
          streamStopped = true;
          bargeInDetector.clear();
          resolvePendingPlayback(false);
          clearSilenceTimer();
          callHangupReason = callHangupReason || 'plivo_stream_stop';
          transcriptBuffer.flush();
          sendAudioToStt(Buffer.alloc(0), true);
          if (sarvam.readyState === WebSocket.OPEN) {
            sarvam.flush();
          }
          void finalizeCall(currentStage === 'COMPLETED' ? undefined : CallOutcome.CALL_DISCONNECTED);
          plivo.close(1000, 'Call ended');
        }
      };
      const bufferedMessageCount = activatePlivoMessageBuffer();
      logStreamTiming('plivo_early_messages_replayed', {
        bufferedMessages: bufferedMessageCount,
      });

      plivo.on('close', (code, reason) => {
        bargeInDetector.clear();
        resolvePendingPlayback(false);
        ttsSession.close();
        clearSilenceTimer();
        transcriptBuffer.clear();
        if (!callHangupReason) {
          callHangupReason = currentStage === 'COMPLETED'
            ? 'dialogue_completed'
            : 'plivo_stream_closed';
        }
        console.info(JSON.stringify({
          event: 'call_hangup_reason',
          callId,
          streamElapsedMs: Math.round(performance.now() - streamConnectedAt),
          streamStarted: hasStarted,
          greetingStarted: greetingTranscriptGate.hasStarted,
          reason: callHangupReason,
          socketCode: code,
          socketReason: reason.toString(),
        }));
        sarvam.close();
        void finalizeCall(
          finalFallbackOutcome
            ?? (currentStage === 'COMPLETED' ? undefined : CallOutcome.CALL_DISCONNECTED),
        );
        void redis.del(`agent-call:${callId}`);
      });
      plivo.on('error', (error) => {
        console.error(JSON.stringify({
          event: 'plivo_stream_error',
          callId,
          timestamp: new Date().toISOString(),
          streamElapsedMs: Math.round(performance.now() - streamConnectedAt),
          message: error.message,
        }));
        callHangupReason = 'plivo_stream_error';
        finalFallbackOutcome = 'PROVIDER_FAILED';
        sarvam.close();
        void hangupPlivoCall(prisma, callId, context.tenantId, callHangupReason)
          .catch((hangupError: unknown) => {
            console.error(JSON.stringify({
              event: 'plivo_api_hangup_failed',
              callId,
              message: hangupError instanceof Error ? hangupError.message : 'unknown error',
            }));
          })
          .finally(() => void finalizeCall('PROVIDER_FAILED'));
      });
    }).catch((error: unknown) => {
      void sttStartupPromise.then(
        (sttStartup) => sttStartup.connection?.close(),
        () => undefined,
      );
      logStreamTiming('agent_call_context_failed', {
        message: error instanceof Error ? error.message : 'unknown error',
      });
      plivo.close(1011, 'Call context could not be loaded');
    });
  });

  server.on('listening', () => {
    console.log(JSON.stringify({ event: 'agent_stream_ready', port }));
  });
  server.on('error', (error) => {
    console.error(JSON.stringify({ event: 'agent_stream_server_error', message: error.message }));
  });
  return server;
}
