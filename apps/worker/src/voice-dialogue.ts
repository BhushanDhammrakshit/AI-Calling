export const MAX_UNPRODUCTIVE_TURNS = 3;
export const TRANSCRIPT_DEBOUNCE_MS = 800;

export function mergeTranscriptFragments(
  current: string,
  fragment: string,
): string {
  const left = current.trim().replace(/\s+/g, ' ');
  const right = fragment.trim().replace(/\s+/g, ' ');
  if (!left) return right;
  if (!right) return left;

  const leftLower = left.toLocaleLowerCase();
  const rightLower = right.toLocaleLowerCase();
  if (leftLower.includes(rightLower)) return left;
  if (rightLower.includes(leftLower)) return right;

  const leftWords = left.split(' ');
  const rightWords = right.split(' ');
  for (let overlap = Math.min(leftWords.length, rightWords.length); overlap > 0; overlap -= 1) {
    const leftTail = leftWords.slice(-overlap).join(' ').toLocaleLowerCase();
    const rightHead = rightWords.slice(0, overlap).join(' ').toLocaleLowerCase();
    if (leftTail === rightHead) {
      return [...leftWords, ...rightWords.slice(overlap)].join(' ');
    }
  }
  return `${left} ${right}`;
}

export class TranscriptTurnBuffer {
  private text = '';
  private timeout: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly onFlush: (text: string) => void,
    private readonly debounceMs = TRANSCRIPT_DEBOUNCE_MS,
  ) {}

  add(fragment: string): void {
    this.text = mergeTranscriptFragments(this.text, fragment);
    if (!this.text) return;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = setTimeout(() => this.flush(), this.debounceMs);
  }

  flush(): string {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined;
    const text = this.text;
    this.text = '';
    if (text) this.onFlush(text);
    return text;
  }

  clear(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined;
    this.text = '';
  }
}

export class InitialGreetingTranscriptGate<T> {
  private state: 'waiting' | 'playing' | 'complete' = 'waiting';
  private pendingTranscript: T | undefined;

  get hasStarted(): boolean {
    return this.state !== 'waiting';
  }

  get isPlaying(): boolean {
    return this.state === 'playing';
  }

  get shouldQueueTranscript(): boolean {
    return this.state !== 'complete';
  }

  get hasPendingTranscript(): boolean {
    return this.pendingTranscript !== undefined;
  }

  enqueue(transcript: T): boolean {
    if (!this.shouldQueueTranscript || this.pendingTranscript !== undefined) return false;
    this.pendingTranscript = transcript;
    return true;
  }

  start(): boolean {
    if (this.state !== 'waiting') return false;
    this.state = 'playing';
    return true;
  }

  complete(): T | undefined {
    if (this.state !== 'playing') return undefined;
    this.state = 'complete';
    const transcript = this.pendingTranscript;
    this.pendingTranscript = undefined;
    return transcript;
  }
}

function dateKeyInTimeZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!year || !month || !day) throw new Error('Unable to format call date');
  return `${year}-${month}-${day}`;
}

export function buildPaymentCallDateContext(
  dueDate: string | null,
  now: Date,
  timeZone: string,
  extensionLimitDays: number,
): {
  dueDate: string | null;
  daysOverdue: number | null;
  latestAllowedDate: string | null;
  todayDate: string;
  todayWeekday: string;
} {
  const todayDate = dateKeyInTimeZone(now, timeZone);
  const todayWeekday = new Intl.DateTimeFormat('mr-IN', {
    timeZone,
    weekday: 'long',
  }).format(now);
  const parsedDueDate = dueDate ? new Date(dueDate) : null;
  const dueDateKey = parsedDueDate && !Number.isNaN(parsedDueDate.getTime())
    ? dateKeyInTimeZone(parsedDueDate, timeZone)
    : null;

  if (!dueDateKey) {
    return {
      dueDate: null,
      daysOverdue: null,
      latestAllowedDate: null,
      todayDate,
      todayWeekday,
    };
  }

  const todayTimestamp = Date.parse(`${todayDate}T00:00:00.000Z`);
  const dueTimestamp = Date.parse(`${dueDateKey}T00:00:00.000Z`);
  const daysOverdue = Math.max(0, Math.floor((todayTimestamp - dueTimestamp) / 86_400_000));
  const latestDate = new Date(`${dueDateKey}T00:00:00.000Z`);
  latestDate.setUTCDate(latestDate.getUTCDate() + Math.max(0, Math.trunc(extensionLimitDays)));

  return {
    dueDate: dueDateKey,
    daysOverdue,
    latestAllowedDate: latestDate.toISOString().slice(0, 10),
    todayDate,
    todayWeekday,
  };
}

const supportedSttLanguages = new Set([
  'as-IN', 'bn-IN', 'brx-IN', 'doi-IN', 'en-IN', 'gu-IN', 'hi-IN',
  'kn-IN', 'kok-IN', 'ks-IN', 'mai-IN', 'ml-IN', 'mni-IN', 'mr-IN',
  'ne-IN', 'or-IN', 'pa-IN', 'sa-IN', 'sat-IN', 'sd-IN', 'ta-IN',
  'te-IN', 'ur-IN',
]);

const shortValidAnswers = /^(?:ok|okay|yes|yeah|yep|no|speaking|correct|हो|होय|हां|हाँ|नाही|नाय|બરાબર|ஆம்|అవును|ಹೌದು|হ্যাঁ)$/i;

export function buildCallOpeningText(context: {
  customerName: string;
  businessName: string;
  language: string;
  pendingAmount: string | null;
  daysOverdue?: number | null;
}): string {
  const firstName = context.customerName.trim().split(/\s+/)[0] || 'there';
  const amount = context.pendingAmount;
  const openings: Record<string, string> = {
    English: `Hello ${firstName}, this is ${context.businessName} calling about your account.`,
    Hindi: `नमस्ते ${firstName} जी, मैं ${context.businessName} से आपके खाते के बारे में बात कर रहा हूँ।`,
    Marathi: `नमस्कार ${firstName}जी, मी ${context.businessName} मधून तुमच्या खात्याबद्दल बोलत आहे.`,
    Gujarati: `નમસ્તે ${firstName}જી, હું ${context.businessName}થી તમારા ખાતા વિશે વાત કરું છું.`,
    Tamil: `வணக்கம் ${firstName}, நான் ${context.businessName}-இலிருந்து உங்கள் கணக்கு பற்றி பேசுகிறேன்.`,
    Telugu: `నమస్కారం ${firstName}, నేను ${context.businessName} నుండి మీ ఖాతా గురించి మాట్లాడుతున్నాను.`,
    Kannada: `ನಮಸ್ಕಾರ ${firstName}, ನಾನು ${context.businessName}ನಿಂದ ನಿಮ್ಮ ಖಾತೆಯ ಬಗ್ಗೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ.`,
    Bengali: `নমস্কার ${firstName}, আমি ${context.businessName} থেকে আপনার অ্যাকাউন্টের বিষয়ে বলছি।`,
  };
  const amountSentences: Record<string, string> = {
    English: amount ? `Your pending balance is ${amount} rupees.` : '',
    Hindi: amount ? `${amount} रुपये का भुगतान बाकी है।` : '',
    Marathi: amount
      ? context.daysOverdue && context.daysOverdue > 0
        ? `तुमची ${amount} रुपयांची थकबाकी ${context.daysOverdue} दिवसांपासून बाकी आहे.`
        : `तुमची ${amount} रुपये बाकी आहेत.`
      : '',
    Gujarati: amount ? `તમારી બાકી રકમ ${amount} રૂપિયા છે.` : '',
    Tamil: amount ? `நிலுவைத் தொகை ${amount} ரூபாய்.` : '',
    Telugu: amount ? `మీ బకాయి మొత్తం ${amount} రూపాయలు.` : '',
    Kannada: amount ? `ನಿಮ್ಮ ಬಾಕಿ ಮೊತ್ತ ${amount} ರೂಪಾಯಿಗಳು.` : '',
    Bengali: amount ? `আপনার বকেয়া ${amount} টাকা।` : '',
  };
  const questions: Record<string, string> = {
    English: 'When do you expect to pay?',
    Hindi: 'आप कब तक भुगतान कर पाएँगे?',
    Marathi: 'तुम्ही कधीपर्यंत पैसे भरू शकाल?',
    Gujarati: 'તમે ક્યારે ચુકવણી કરી શકશો?',
    Tamil: 'எப்போது பணம் செலுத்துவீர்கள்?',
    Telugu: 'మీరు ఎప్పటికి చెల్లించగలరు?',
    Kannada: 'ನೀವು ಯಾವಾಗ ಪಾವತಿಸಬಹುದು?',
    Bengali: 'আপনি কবে পেমেন্ট করতে পারবেন?',
  };
  return [
    openings[context.language] ?? openings.English,
    amountSentences[context.language] ?? amountSentences.English,
    questions[context.language] ?? questions.English,
  ].filter(Boolean).join(' ');
}

export function isTranscriptAcceptable(
  text: string,
  confidence?: number,
  language?: string,
): boolean {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized || (confidence !== undefined && confidence < 0.4)) return false;
  if (language && !['auto', 'unknown'].includes(language) && !supportedSttLanguages.has(language)) {
    return false;
  }
  return normalized.replace(/[^\p{L}\p{N}]/gu, '').length >= 3
    || shortValidAnswers.test(normalized);
}

export function isWrongRecipientResponse(text: string): boolean {
  return /\b(?:wrong number|wrong person|not me|you have the wrong number)\b|गलत नंबर|गलत व्यक्ति|मैं वह व्यक्ति नहीं|चुकीचा नंबर|चुकीची व्यक्ती|हा माझा नंबर नाही|ખોટો નંબર|தவறான எண்|తప్పు నంబర్|ತಪ್ಪು ನಂಬರ್/i
    .test(text.trim().toLocaleLowerCase());
}

export function advanceUnproductiveTurns(
  current: number,
  productive: boolean,
): number {
  return productive ? 0 : current + 1;
}

export async function finishCallAfterSpeech(
  playClosingSpeech: () => Promise<void>,
  hangup: () => Promise<void>,
  closeSockets: () => void,
): Promise<void> {
  try {
    await playClosingSpeech();
    await hangup();
  } finally {
    closeSockets();
  }
}
