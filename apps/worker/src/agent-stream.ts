import { createHmac, timingSafeEqual } from 'crypto';
import { CallOutcome, CallStatus, PrismaClient } from '@prisma/client';
import IORedis from 'ioredis';
import { SarvamAIClient } from 'sarvamai';
import WebSocket, { RawData, WebSocketServer } from 'ws';
import {
  applyConversationTurn,
  buildSystemPrompt,
  ConversationStage,
  parseStructuredAiResponse,
  PaymentOutcome,
  StructuredAiResponse,
} from '@ai-calling/payment-workflow';
import type { AgentCallContext } from './call-worker';
import { finalizeCallOutcome } from './call-outcomes';

interface PlivoEvent {
  event?: string;
  start?: { streamId?: string };
  media?: { payload?: string };
}

interface SarvamTtsEvent {
  type?: string;
  data?: {
    audio?: string;
    event_type?: string;
    message?: string;
  };
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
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

function parseJson<T>(raw: RawData): T {
  return JSON.parse(raw.toString()) as T;
}

function verifySignature(callId: string, signature: string): boolean {
  const secret = process.env.AGENTSTREAM_SECRET;
  if (!secret) return false;
  const expected = createHmac('sha256', secret).update(callId).digest();
  const supplied = Buffer.from(signature, 'hex');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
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

export const PLIVO_AUDIO_CHUNK_BYTES = 160;
export const PLIVO_SAMPLE_RATE = 8000;
export const SARVAM_STT_SAMPLE_RATE = 16000;
export const SARVAM_TTS_SAMPLE_RATE = 24000;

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

function readWavPcm16(audio: Buffer): { pcm: Buffer; sampleRate: number } | null {
  if (
    audio.length < 12
    || audio.toString('ascii', 0, 4) !== 'RIFF'
    || audio.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return null;
  }

  let format:
    | { audioFormat: number; channels: number; sampleRate: number; bitsPerSample: number }
    | undefined;
  let data: Buffer | undefined;
  let offset = 12;
  while (offset + 8 <= audio.length) {
    const chunkId = audio.toString('ascii', offset, offset + 4);
    const chunkSize = audio.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;
    if (chunkEnd > audio.length) {
      throw new Error('Sarvam TTS returned a truncated WAV file');
    }

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      format = {
        audioFormat: audio.readUInt16LE(chunkStart),
        channels: audio.readUInt16LE(chunkStart + 2),
        sampleRate: audio.readUInt32LE(chunkStart + 4),
        bitsPerSample: audio.readUInt16LE(chunkStart + 14),
      };
    } else if (chunkId === 'data' && !data) {
      data = audio.subarray(chunkStart, chunkEnd);
    }
    offset = chunkEnd + (chunkSize % 2);
  }

  if (!format || !data) {
    throw new Error('Sarvam TTS returned an invalid WAV file');
  }
  if (
    format.audioFormat !== 1
    || format.channels !== 1
    || format.bitsPerSample !== 16
    || format.sampleRate <= 0
  ) {
    throw new Error('Sarvam TTS WAV audio must be mono PCM16');
  }
  if (data.length % 2 !== 0) {
    throw new Error('Sarvam TTS WAV audio has an invalid PCM16 length');
  }
  return { pcm: data, sampleRate: format.sampleRate };
}

export function prepareTtsPcm16(
  audio: Buffer,
  fallbackSampleRate: number,
): Buffer {
  const wav = readWavPcm16(audio);
  const pcm = wav?.pcm ?? audio;
  const sampleRate = wav?.sampleRate ?? fallbackSampleRate;
  return resamplePcm16(pcm, sampleRate, PLIVO_SAMPLE_RATE);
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
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error('SARVAM_API_KEY is not configured');
  const model = process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash';
  if (model !== 'bulbul:v4-flash' && model !== 'bulbul:v3') {
    throw new Error('SARVAM_TTS_MODEL must be bulbul:v4-flash or bulbul:v3');
  }
  const speaker = process.env.SARVAM_TTS_SPEAKER
    ?? (model === 'bulbul:v4-flash' ? 'shubh_enhi_ads' : 'shubh');
  if (
    (model === 'bulbul:v4-flash' && !speaker.includes('_'))
    || (model === 'bulbul:v3' && speaker.includes('_'))
  ) {
    throw new Error('SARVAM_TTS_SPEAKER is incompatible with SARVAM_TTS_MODEL');
  }
  const url = new URL('wss://api.sarvam.ai/text-to-speech/ws');
  url.searchParams.set('model', model);
  url.searchParams.set('send_completion_event', 'true');

  return new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(url, {
      headers: { 'Api-Subscription-Key': apiKey },
    });
    let pendingPcm = Buffer.alloc(0);
    let audioProcessing = Promise.resolve();
    let hasAudio = false;
    let settled = false;
    const timeout = setTimeout(() => {
      fail(new Error('Sarvam TTS WebSocket timed out'));
    }, 20_000);

    const cleanup = () => {
      clearTimeout(timeout);
    };
    const closeSocket = () => {
      if (socket.readyState === WebSocket.OPEN) socket.close();
      else socket.terminate();
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      closeSocket();
      if (error) {
        reject(error);
        return;
      }
      resolve();
    };
    const fail = (error: Error) => finish(error);

    socket.on('open', () => {
      try {
        socket.send(JSON.stringify({
          type: 'config',
          data: {
            language_code: languageCodes[language] ?? 'hi-IN',
            speaker,
            pace: 1,
            speech_sample_rate: SARVAM_TTS_SAMPLE_RATE,
            output_audio_codec: 'linear16',
          },
        }));
        socket.send(JSON.stringify({
          type: 'text',
          data: { text: text.slice(0, 2500) },
        }));
        socket.send(JSON.stringify({ type: 'flush' }));
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Sarvam TTS WebSocket request failed'));
      }
    });

    socket.on('message', (raw) => {
      let event: SarvamTtsEvent;
      try {
        event = parseJson<SarvamTtsEvent>(raw);
      } catch {
        fail(new Error('Sarvam TTS WebSocket returned invalid JSON'));
        return;
      }

      if (event.type === 'audio' && event.data?.audio) {
        const chunk = Buffer.from(event.data.audio, 'base64');
        hasAudio = true;
        pendingPcm = Buffer.concat([pendingPcm, chunk]);
        const completeLength = pendingPcm.length - (pendingPcm.length % 2);
        if (!completeLength) return;
        const pcm = pendingPcm.subarray(0, completeLength);
        pendingPcm = pendingPcm.subarray(completeLength);
        try {
          const mulaw = pcmToMulaw(prepareTtsPcm16(pcm, SARVAM_TTS_SAMPLE_RATE));
          if (mulaw.length) {
            audioProcessing = audioProcessing.then(() => onAudio(mulaw, false));
          }
        } catch (error) {
          fail(error instanceof Error ? error : new Error('Sarvam TTS audio conversion failed'));
        }
      } else if (event.type === 'event' && event.data?.event_type === 'final') {
        if (!hasAudio) {
          fail(new Error('Sarvam TTS WebSocket response did not include audio'));
          return;
        }
        if (pendingPcm.length) {
          fail(new Error('Sarvam TTS returned an incomplete PCM16 audio chunk'));
          return;
        }
        void audioProcessing
          .then(() => onAudio(Buffer.alloc(0), true))
          .then(() => finish())
          .catch((error: unknown) => {
            fail(error instanceof Error ? error : new Error('Sarvam TTS audio streaming failed'));
          });
      } else if (event.type === 'error') {
        fail(new Error(event.data?.message ?? 'Sarvam TTS WebSocket returned an error'));
      }
    });

    socket.on('error', (error) => {
      fail(error instanceof Error ? error : new Error('Sarvam TTS WebSocket connection failed'));
    });
    socket.on('unexpected-response', (_request, response) => {
      response.destroy();
      fail(new Error(`Sarvam TTS WebSocket returned HTTP ${response.statusCode ?? 'unknown'}`));
    });
    socket.on('close', (code, reason) => {
      if (!settled) {
        fail(new Error(`Sarvam TTS WebSocket closed before completion (${code}: ${reason.toString()})`));
      }
    });
  });
}

export async function prepareSpeech(text: string, language: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await createSpeech(text, language, async (audio) => {
    if (audio.length) chunks.push(audio);
  });
  return pcmToMulaw(
    prepareTtsPcm16(Buffer.concat(chunks), SARVAM_TTS_SAMPLE_RATE),
  );
}

function getConfiguredNumber(name: string, fallback: number, minimum: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= minimum ? value : fallback;
}

async function generateReply(messages: ChatMessage[], callId: string): Promise<StructuredAiResponse | null> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error('SARVAM_API_KEY is not configured');
  const attempt = async (): Promise<StructuredAiResponse | null> => {
    const response = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.SARVAM_CHAT_MODEL ?? 'sarvam-105b-conversations',
        messages,
        max_tokens: getConfiguredNumber('SARVAM_CHAT_MAX_TOKENS', 300, 90),
        temperature: 0.3,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Sarvam chat returned HTTP ${response.status}`);
    const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = result.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('Sarvam chat response did not include a reply');
    return parseStructuredAiResponse(content);
  };

  let parsed = await attempt();
  if (!parsed) {
    console.error(JSON.stringify({
      event: 'voice_model_invalid_response',
      callId,
      attempt: 1,
    }));
    parsed = await attempt();
    if (!parsed) {
      console.error(JSON.stringify({
        event: 'voice_model_invalid_response',
        callId,
        attempt: 2,
      }));
    }
  }
  return parsed;
}

async function sendSpeech(
  text: string,
  context: AgentCallContext,
  plivo: WebSocket,
  generation: number,
  currentGeneration: () => number,
) {
  let pendingMulaw = Buffer.alloc(0);
  const sendChunk = async (chunk: Buffer) => {
    if (generation !== currentGeneration() || plivo.readyState !== WebSocket.OPEN) return;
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
    await new Promise((resolve) => setTimeout(resolve, 20));
  };

  await createSpeech(text, context.language, async (audio, final) => {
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
}

async function sendPreparedSpeech(
  audio: Buffer,
  plivo: WebSocket,
  generation: number,
  currentGeneration: () => number,
) {
  for (let offset = 0; offset < audio.length; offset += PLIVO_AUDIO_CHUNK_BYTES) {
    if (generation !== currentGeneration() || plivo.readyState !== WebSocket.OPEN) return;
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
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function customerData(context: AgentCallContext): Record<string, unknown> {
  return {
    name: context.customerName,
    mobileNumber: context.mobileNumber,
    preferredLanguage: context.preferredLanguage ?? context.language,
    pendingAmount: context.pendingAmount,
    dueDate: context.dueDate,
    paymentStatus: context.paymentStatus,
    notes: context.customerNotes,
  };
}

function toCallOutcome(outcome: PaymentOutcome): CallOutcome {
  return outcome as CallOutcome;
}

function fallbackSpeech(stage: ConversationStage, context: AgentCallContext): string {
  if (stage === 'GREETING' || stage === 'WAITING_FOR_CUSTOMER') {
    return `नमस्कार ${context.customerName.split(/\s+/)[0]}जी, मी ${context.businessName} मधून बोलत आहे.`;
  }
  if (stage === 'PAYMENT_REMINDER') {
    return context.pendingAmount
      ? `तुमचे ${context.pendingAmount} रुपये बाकी आहेत. तुम्ही कधीपर्यंत भरू शकाल?`
      : 'तुम्ही हा भुगतान कधी करणार आहात?';
  }
  if (stage === 'COLLECTING_REASON') return 'तुम्ही हे भुगतान का पुढे ढकलत आहात?';
  if (stage === 'COLLECTING_PAYMENT_DATE') return 'तुम्ही कधीपर्यंत भरू शकाल?';
  return 'कृपया थोडक्यात स्पष्ट करा.';
}

function fallbackStructuredResponse(
  stage: ConversationStage,
  context: AgentCallContext,
): StructuredAiResponse {
  return {
    speech_text: fallbackSpeech(stage, context),
    intent: stage === 'GREETING' ? 'GREETING' : 'UNCLEAR_RESPONSE',
    payment_date: null,
    payment_reason: null,
    call_status: 'CONVERSATION_COMPLETED',
    next_action: 'wait',
    requires_followup: false,
  };
}

async function startSarvamSocket(context: AgentCallContext) {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error('SARVAM_API_KEY is not configured');
  const model = process.env.SARVAM_STT_MODEL ?? 'saaras:v4';
  if (model !== 'saaras:v4' && model !== 'saaras:v3') {
    throw new Error('SARVAM_STT_MODEL must be saaras:v4 or saaras:v3');
  }
  const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });
  const socket = await client.speechToTextStreaming.connect({
    'language-code': languageCodes[context.language] ?? 'hi-IN',
    model,
    input_audio_codec: 'wav',
    sample_rate: String(SARVAM_STT_SAMPLE_RATE),
    'Api-Subscription-Key': apiKey,
    high_vad_sensitivity: 'false',
    vad_signals: 'true',
    reconnectAttempts: 0,
  });
  let timeout: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      socket.waitForOpen(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Sarvam STT WebSocket connection timed out')),
          10_000,
        );
      }),
    ]);
    return socket;
  } catch (error) {
    socket.close();
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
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
    if (!verifySignature(callId, signature)) {
      plivo.close(1008, 'Invalid stream authorization');
      return;
    }

    void redis.get(`agent-call:${callId}`).then(async (serializedContext) => {
      if (!serializedContext) {
        plivo.close(1008, 'Call context expired');
        return;
      }

      const context = JSON.parse(serializedContext) as AgentCallContext;
      const sarvam = await startSarvamSocket(context);
      let streamSid = '';
      let generation = 0;
      let hasStarted = false;
      let hasGreeted = false;
      let replyQueue = Promise.resolve();
      let aiSpeaking = false;
      let aiSpeakingStartedAt = 0;
      let vadSpeechSeen = false;
      let vadSpeechStartedAt = 0;
      let vadSpeechEndedAt = 0;
      let pendingCustomerSpeech: Array<{ text: string; durationMs: number }> = [];
      let processPendingCustomerSpeech = () => {};
      const conversationMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      let finalizePromise: Promise<void> | null = null;
      const audioQueue: string[] = [];
      let currentStage: ConversationStage = 'GREETING';
      let paymentReason: string | null = null;
      let promisedPaymentDate: string | null = null;
      let requiresFollowup = false;
      let followUpReason: string | null = null;
      let paymentClaimedPaid = false;
      let endRequested = false;
      let silenceTimer: NodeJS.Timeout | undefined;
      let silenceTimerGeneration = 0;
      let speechActivityGeneration = 0;
      let lastProcessedTranscript = '';
      let lastProcessedTranscriptAt = 0;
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

      const clearSilenceTimer = () => {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = undefined;
      };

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

      const reply = (
        response: StructuredAiResponse,
        closeAfter = false,
        preparedAudio?: Buffer,
      ): Promise<void> => {
        const queuedReply = replyQueue.then(async () => {
          conversationMessages.push({ role: 'assistant', content: response.speech_text });
          aiSpeaking = true;
          aiSpeakingStartedAt = Date.now();
          try {
            if (preparedAudio) {
              await sendPreparedSpeech(preparedAudio, plivo, generation, () => generation);
            } else {
              await sendSpeech(response.speech_text, context, plivo, generation, () => generation);
            }
          } finally {
            aiSpeaking = false;
            processPendingCustomerSpeech();
          }
          if (closeAfter && !endRequested && plivo.readyState === WebSocket.OPEN) {
            endRequested = true;
            plivo.close(1000, 'Conversation completed');
          }
        });
        replyQueue = queuedReply;
        void queuedReply.catch((error: unknown) => {
          console.error(JSON.stringify({ event: 'voice_reply_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
          plivo.close(1011, 'Voice response failed');
        });
        return queuedReply;
      };

      const requestReply = async (
        customerText: string,
        intentHint?: StructuredAiResponse['intent'],
        preparedResponse?: StructuredAiResponse,
        preparedAudio?: Buffer,
      ) => {
        const activityGeneration = speechActivityGeneration;
        const prompt = buildSystemPrompt({
          businessName: context.businessName,
          customerData: customerData(context),
          knowledgeBase: context.script,
          language: context.language,
          currentDate: JSON.stringify({
            iso: new Date().toISOString(),
            timeZone,
          }),
          paymentExtensionLimit: extensionLimit,
          flowStage: currentStage,
        });
        let modelResponse: StructuredAiResponse | null = preparedResponse ?? null;
        if (!modelResponse) {
          try {
            modelResponse = await generateReply(
              buildModelMessages(prompt, conversationMessages, customerText),
              callId,
            );
          } catch (error) {
            console.error(JSON.stringify({
              event: 'voice_model_generation_failed',
              callId,
              message: error instanceof Error ? error.message : 'unknown error',
            }));
          }
        }
        const fallbackStage = currentStage === 'WAITING_FOR_CUSTOMER'
          ? 'PAYMENT_REMINDER'
          : currentStage;
        const safeModelResponse = modelResponse ?? fallbackStructuredResponse(fallbackStage, context);
        if (intentHint) safeModelResponse.intent = intentHint;
        const result = applyConversationTurn(
          currentStage,
          customerText,
          safeModelResponse,
          new Date(),
          timeZone,
          extensionLimit,
          paymentReason,
        );
        currentStage = result.stage;
        promisedPaymentDate = result.promisedPaymentDate ?? promisedPaymentDate;
        paymentReason = result.paymentReason;
        requiresFollowup = result.requiresFollowup;
        followUpReason = result.followUpReason;
        paymentClaimedPaid = result.paymentClaimedPaid;
        await persistWorkflow(currentStage, result.response, result.completed);
        const timerGeneration = ++silenceTimerGeneration;
        clearSilenceTimer();
        const replyPromise = reply(result.response, result.completed, preparedAudio);
        if (!result.completed && result.response.next_action === 'wait') {
          void replyPromise.then(() => {
            if (
              timerGeneration !== silenceTimerGeneration ||
              activityGeneration !== speechActivityGeneration ||
              currentStage !== result.stage ||
              endRequested
            ) {
              return;
            }
            silenceTimer = setTimeout(() => {
              silenceTimer = undefined;
              if (
                timerGeneration !== silenceTimerGeneration ||
                activityGeneration !== speechActivityGeneration ||
                currentStage !== result.stage ||
                endRequested
              ) {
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
              };
              currentStage = 'COMPLETED';
              requiresFollowup = true;
              followUpReason = 'Customer did not respond.';
              silenceTimerGeneration += 1;
              void persistWorkflow(currentStage, response, true, CallOutcome.NO_RESPONSE)
                .then(() => reply(response, true))
                .catch((error: unknown) => {
                  console.error(JSON.stringify({
                    event: 'no_response_persistence_failed',
                    callId,
                    message: error instanceof Error ? error.message : 'unknown error',
                  }));
                  plivo.close(1011, 'Call outcome could not be saved');
                });
            }, silenceTimeoutMs);
          }).catch(() => undefined);
        }
      };

      const resetVadSpeech = () => {
        vadSpeechSeen = false;
        vadSpeechStartedAt = 0;
        vadSpeechEndedAt = 0;
      };

      const handleTranscript = (text: string) => {
        const normalizedText = text.trim().replace(/\s+/g, ' ').toLowerCase();
        const now = Date.now();
        if (
          endRequested ||
          currentStage === 'COMPLETED' ||
          (normalizedText === lastProcessedTranscript && now - lastProcessedTranscriptAt < 1500)
        ) {
          resetVadSpeech();
          return;
        }
        const vadSpeechDurationMs = vadSpeechEndedAt - vadSpeechStartedAt;
        const nowForBargeIn = Date.now();
        if (
          !vadSpeechSeen
          || vadSpeechDurationMs < 350
          || (aiSpeaking && nowForBargeIn - aiSpeakingStartedAt < 700)
        ) {
          if (aiSpeaking && vadSpeechDurationMs >= 350) {
            pendingCustomerSpeech.push({
              text: text.slice(0, 1000),
              durationMs: vadSpeechDurationMs,
            });
          }
          resetVadSpeech();
          return;
        }
        resetVadSpeech();
        speechActivityGeneration += 1;
        silenceTimerGeneration += 1;
        clearSilenceTimer();
        lastProcessedTranscript = normalizedText;
        lastProcessedTranscriptAt = now;
        if (isOptOut(text)) {
          generation += 1;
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
            console.error(JSON.stringify({ event: 'call_opt_out_persistence_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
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

          currentStage = 'COMPLETED';
          void persistWorkflow(currentStage, response, true).then(() => reply(response, true));
          return;
        }

        conversationMessages.push({ role: 'user', content: text.slice(0, 1000) });
        replyQueue = replyQueue.then(async () => {
          await requestReply(text.slice(0, 1000));
        });
        void replyQueue.catch((error: unknown) => {
          console.error(JSON.stringify({ event: 'voice_reply_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
          plivo.close(1011, 'Voice response failed');
        });
      };

      processPendingCustomerSpeech = () => {
        const pending = pendingCustomerSpeech.splice(0);
        for (const item of pending) {
          const endedAt = Date.now();
          vadSpeechSeen = true;
          vadSpeechStartedAt = endedAt - item.durationMs;
          vadSpeechEndedAt = endedAt;
          handleTranscript(item.text);
        }
      };

      const greetWhenReady = () => {
        if (hasGreeted || !hasStarted || sarvam.readyState !== WebSocket.OPEN) return;
        hasGreeted = true;
        if (context.preparedGreeting) {
          const response: StructuredAiResponse = {
            speech_text: context.preparedGreeting.text,
            intent: 'GREETING',
            payment_date: null,
            payment_reason: null,
            call_status: 'CONVERSATION_COMPLETED',
            next_action: 'wait',
            requires_followup: false,
          };
          void requestReply(
            '',
            'GREETING',
            response,
            Buffer.from(context.preparedGreeting.audioBase64, 'base64'),
          ).catch((error: unknown) => {
            console.error(JSON.stringify({ event: 'prepared_voice_greeting_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
            plivo.close(1011, 'Voice greeting failed');
          });
          return;
        }
        void requestReply('Begin the call now with a short, natural introduction.', 'GREETING').catch((error: unknown) => {
          console.error(JSON.stringify({ event: 'voice_greeting_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
          plivo.close(1011, 'Voice greeting failed');
        });
      };

      const finalizeCall = async (
        fallbackOutcome?: Parameters<typeof finalizeCallOutcome>[1]['fallbackOutcome'],
      ) => {
        if (!finalizePromise) {
          finalizePromise = replyQueue.catch(() => undefined).then(() => finalizeCallOutcome(prisma, {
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
            })).catch((error: unknown) => {
            console.error(JSON.stringify({
              event: 'call_outcome_persistence_failed',
              callId,
              message: error instanceof Error ? error.message : 'unknown error',
            }));
            });
        }
        return finalizePromise;
      };

      sarvam.on('open', () => {
        for (const wavAudio of audioQueue.splice(0)) {
          sarvam.transcribe({
            audio: wavAudio,
            sample_rate: SARVAM_STT_SAMPLE_RATE,
            encoding: 'audio/wav',
          });
        }
        greetWhenReady();
      });

      sarvam.on('message', (event) => {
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
        } else if (
          event.type === 'events'
          && data
          && 'signal_type' in data
          && data.signal_type === 'END_SPEECH'
        ) {
          vadSpeechEndedAt = Date.now();
        } else if (
          event.type === 'data'
          && data
          && 'transcript' in data
          && data.transcript.trim()
        ) {
          speechActivityGeneration += 1;
          silenceTimerGeneration += 1;
          clearSilenceTimer();
          generation += 1;
          if (streamSid && plivo.readyState === WebSocket.OPEN) {
            plivo.send(JSON.stringify({ event: 'clearAudio', streamId: streamSid }));
          }
          handleTranscript(data.transcript.trim());
        } else if (
          event.type === 'error'
          && data
          && 'code' in data
          && 'error' in data
        ) {
          console.error(JSON.stringify({
            event: 'sarvam_stream_error',
            callId,
            code: data.code,
            message: data.error,
          }));
          plivo.close(1011, 'Speech recognition failed');
        }
      });

      sarvam.on('error', (error) => {
        console.error(JSON.stringify({ event: 'sarvam_stream_connection_failed', callId, message: error.message }));
        plivo.close(1011, 'Speech recognition connection failed');
      });

      sarvam.on('close', () => {
        if (plivo.readyState === WebSocket.OPEN) plivo.close(1011, 'Speech recognition disconnected');
      });

      plivo.on('message', (raw) => {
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
          greetWhenReady();
        } else if (event.event === 'media' && event.media?.payload) {
          if (sarvam.readyState === WebSocket.OPEN) {
            const mulaw = Buffer.from(event.media.payload, 'base64');
            const pcm8k = mulawToPcm(mulaw);
            const pcm16k = resamplePcm16(
              pcm8k,
              PLIVO_SAMPLE_RATE,
              SARVAM_STT_SAMPLE_RATE,
            );
            sarvam.transcribe({
              audio: pcm16ToWav(pcm16k, SARVAM_STT_SAMPLE_RATE).toString('base64'),
              sample_rate: SARVAM_STT_SAMPLE_RATE,
              encoding: 'audio/wav',
            });
          } else if (audioQueue.length < 20) {
            const pcm8k = mulawToPcm(Buffer.from(event.media.payload, 'base64'));
            const pcm16k = resamplePcm16(
              pcm8k,
              PLIVO_SAMPLE_RATE,
              SARVAM_STT_SAMPLE_RATE,
            );
            audioQueue.push(pcm16ToWav(pcm16k, SARVAM_STT_SAMPLE_RATE).toString('base64'));
          } else {
            console.error(JSON.stringify({ event: 'sarvam_audio_queue_full', callId }));
            plivo.close(1013, 'Speech recognition is overloaded');
          }
        } else if (event.event === 'stop') {
          if (sarvam.readyState === WebSocket.OPEN) {
            sarvam.flush();
          }
          void finalizeCall(currentStage === 'COMPLETED' ? undefined : CallOutcome.CALL_DISCONNECTED);
          plivo.close(1000, 'Call ended');
        }
      });

      plivo.on('close', () => {
        sarvam.close();
        void finalizeCall(currentStage === 'COMPLETED' ? undefined : CallOutcome.CALL_DISCONNECTED);
        void redis.del(`agent-call:${callId}`);
      });
      plivo.on('error', (error) => {
        console.error(JSON.stringify({ event: 'plivo_stream_error', callId, message: error.message }));
        sarvam.close();
        void finalizeCall('PROVIDER_FAILED');
      });
    }).catch((error: unknown) => {
      console.error(JSON.stringify({ event: 'agent_call_context_failed', callId, message: error instanceof Error ? error.message : 'unknown error' }));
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
