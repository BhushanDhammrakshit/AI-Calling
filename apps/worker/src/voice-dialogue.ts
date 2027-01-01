export const MAX_UNPRODUCTIVE_TURNS = 3;
export const TRANSCRIPT_DEBOUNCE_MS = 800;
export const GREETING_RESPONSE_PAUSE_MS = 1500;
export const BARGE_IN_THRESHOLD_MS = 400;

export class SilenceRetryTracker {
  private reminderSent = false;

  onSilence(): 'remind' | 'end' {
    if (this.reminderSent) return 'end';
    this.reminderSent = true;
    return 'remind';
  }

  onSpeech(): void {
    this.reminderSent = false;
  }
}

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

export class BargeInDetector {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private speechGeneration = 0;

  constructor(
    private readonly onBargeIn: () => void,
    private readonly thresholdMs = BARGE_IN_THRESHOLD_MS,
  ) {}

  speechStarted(aiSpeaking: boolean): void {
    if (!aiSpeaking || this.timer) return;
    const speechGeneration = ++this.speechGeneration;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (speechGeneration === this.speechGeneration) this.onBargeIn();
    }, this.thresholdMs);
  }

  speechEnded(): void {
    this.speechGeneration += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  clear(): void {
    this.speechEnded();
  }
}

export function invalidateSpeechGeneration(
  aiSpeaking: boolean,
  generation: number,
  clearAudio: () => void,
): number {
  if (!aiSpeaking) return generation;
  clearAudio();
  return generation + 1;
}

export class PlaybackCheckpointTracker {
  private readonly pending = new Map<string, (played: boolean) => void>();

  register(name: string, resolve: (played: boolean) => void): void {
    this.pending.set(name, resolve);
  }

  resolve(name: string, played: boolean): boolean {
    const resolve = this.pending.get(name);
    if (!resolve) return false;
    this.pending.delete(name);
    resolve(played);
    return true;
  }

  resolveAll(played: boolean): void {
    for (const name of this.pending.keys()) this.resolve(name, played);
  }
}

const greetingWords = new Set([
  'hello',
  'हॅलो',
  'हेलो',
  'हैलो',
  'नमस्कार',
  'नमस्ते',
]);

export function isGreetingOnlyTranscript(text: string): boolean {
  const words = text.normalize('NFC').toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return words.length > 0 && words.every((word) => greetingWords.has(word));
}

export function isEchoLikeOrTooShortTranscript(text: string, spokenText: string): boolean {
  const normalize = (value: string) => value
    .normalize('NFC')
    .toLocaleLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu)
    ?.join(' ') ?? '';
  const transcript = normalize(text);
  if (transcript.length < 2) return true;
  const spoken = normalize(spokenText);
  return transcript.length >= 8 && spoken.includes(transcript);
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

const shortValidAnswers = /^(?:ok|okay|yes|yeah|yep|no|speaking|correct|उद्या|आज|हो|होय|हां|हाँ|नाही|नाय|હા|ના|नहीं|બરાબર|ஆம்|இல்லை|కాదు|ಇಲ್ಲ|না|అవును|ಹೌದು|হ্যাঁ)$/i;

export interface CallOpeningContext {
  customerName: string;
  businessName: string;
  language: string;
  pendingAmount: string | null;
  daysOverdue?: number | null;
}

export interface CallOpeningSegments {
  identity: string;
  followUp: string;
}

export function buildCallOpeningSegments(context: CallOpeningContext): CallOpeningSegments {
  const firstName = context.customerName.trim().split(/\s+/)[0] || 'there';
  const amount = context.pendingAmount;
  const openings: Record<string, string> = {
    English: `Hello, this is Divya calling on behalf of ${context.businessName}. Am I speaking with ${firstName}?`,
    Hindi: `नमस्ते, मैं दिव्या, ${context.businessName} की ओर से बोल रही हूँ। क्या मेरी बात ${firstName} जी से हो रही है?`,
    Marathi: `नमस्कार, मी दिव्या, ${context.businessName}च्या वतीने बोलत आहे. ${firstName}जी बोलत आहात का?`,
    Gujarati: `નમસ્તે, હું દિવ્યા, ${context.businessName} વતી બોલું છું. શું તમે ${firstName}જી બોલો છો?`,
    Tamil: `வணக்கம், நான் திவ்யா, ${context.businessName} சார்பாக பேசுகிறேன். நீங்கள் ${firstName} தானா?`,
    Telugu: `నమస్కారం, నేను దివ్య, ${context.businessName} తరఫున మాట్లాడుతున్నాను. మీరు ${firstName} గారేనా?`,
    Kannada: `ನಮಸ್ಕಾರ, ನಾನು ದಿವ್ಯಾ, ${context.businessName} ಪರವಾಗಿ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ. ನೀವು ${firstName} ಅವರೇನಾ?`,
    Bengali: `নমস্কার, আমি দিব্যা, ${context.businessName} এর পক্ষ থেকে বলছি। আপনি কি ${firstName} বলছেন?`,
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
  return {
    identity: openings[context.language] ?? openings.English,
    followUp: [
    amountSentences[context.language] ?? amountSentences.English,
    questions[context.language] ?? questions.English,
    ].filter(Boolean).join(' '),
  };
}

export function buildCallOpeningText(context: CallOpeningContext): string {
  return buildCallOpeningSegments(context).identity;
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
    || shortValidAnswers.test(normalized.replace(/[.!?।]+$/u, ''));
}

export function isWrongRecipientResponse(text: string): boolean {
  return /\b(?:wrong number|wrong person|not me|you have the wrong number)\b|गलत नंबर|गलत व्यक्ति|मैं वह व्यक्ति नहीं|चुकीचा नंबर|चुकीची व्यक्ती|हा माझा नंबर नाही|ખોટો નંબર|தவறான எண்|తప్పు నంబర్|ತಪ್ಪು ನಂಬರ್/i
    .test(text.trim().toLocaleLowerCase());
}

export function advanceUnproductiveTurns(
  current: number,
  productive: boolean,
  exempt = false,
): number {
  return exempt ? current : productive ? 0 : current + 1;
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

// Compare a Devanagari transcript with a Latin-script customer record.
// Keep same-script comparisons exact and reject unsupported spellings.
const consonants: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh',
  न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l',
  व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h', ळ: 'l',
};
const vowels: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai',
  'ो': 'o', 'ौ': 'au', '्': '', 'ं': 'n', अ: 'a', आ: 'a', इ: 'i', ई: 'i',
  उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
};

function matchesCustomerName(spoken: string, expected: string): boolean {
  if (spoken === expected) return true;
  const [latin, devanagari] = /^[a-z]+$/.test(spoken) ? [spoken, expected] : [expected, spoken];
  if (!/^[a-z]+$/.test(latin) || !/^\p{Script=Devanagari}+$/u.test(devanagari)) return false;
  let roman = '';
  for (let i = 0; i < devanagari.length; i++) {
    const letter = devanagari[i];
    if (consonants[letter]) {
      roman += consonants[letter];
      if (consonants[devanagari[i + 1]]) roman += 'a';
    } else if (letter in vowels) {
      roman += vowels[letter];
    } else return false;
  }
  return roman === latin;
}

export function confirmsIdentity(text: string, customerName = '', allowShortAnswer = true): boolean {
  const answer = text.normalize('NFC').toLowerCase().replace(/[,.!?।]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const named = answer.match(/^(?:(?:हो|होय|ho|hoy|yes) )?(?:(?:मी|mi|me) )?([\p{L}\p{M} ]+?) (?:बोलत (?:आहे|आहे मी)|बोलतोय|बोलतेय|बोलतो आहे|बोलते आहे|bolat (?:ahe|aahe)|boltoy|boltey|speaking)$/u);
  if (named && customerName.trim()) {
    const expected = customerName.normalize('NFC').trim().toLowerCase().split(/\s+/);
    const spoken = named[1].replace(/ (?:जी|ji)$/u, '');
    const names = spoken.split(' ');
    if ((names.length === 1 || names.length === expected.length)
      && names.every((name, i) => matchesCustomerName(name, expected[i])
        || matchesCustomerName(name.replace(/(?:जी|ji)$/u, ''), expected[i]))) return true;
  }
  if (!allowShortAnswer) return false;
  return /^(?:yes|yes speaking|speaking|yes that'?s me|this is me|हो|होय|हो मीच|मीच|(?:हो )?(?:मी )?बोलत (?:आहे|आहे मी)|(?:हो )?(?:मी )?बोलतोय|(?:हो )?(?:मी )?बोलतेय|हाँ|हां|जी हाँ|जी हां|હા|ஆம்|ஆமாம்|అవును|ಹೌದು|হ্যাঁ)$/u.test(answer);
}

export function contactRequest(text: string): 'optOut' | 'callback' | undefined {
  if (/\b(?:never call|stop calling|remove me|opt[ -]?out|unsubscribe|do not call again|don't call again)\b|पुन्हा (?:फोन|कॉल) करू नका|कधीही (?:फोन|कॉल) करू नका|फिर मत/i.test(text)) return 'optOut';
  if (/\bcall (?:me )?(?:back|later|tomorrow|tonight|this evening)\b|(?:नंतर|उद्या|संध्याकाळी|दुपारी|सकाळी|पुन्हा)\s*(?:फोन|कॉल)?\s*करा|(?:बाद में|कल)\s*(?:फोन|कॉल)?\s*कर(?:ना|ें|ो)/i.test(text)) return 'callback';
  if (/\b(?:don't call|do not call)\s+(?:me )?(?:right )?now\b|(?:आत्ता|आता|अभी)\s*(?:मला )?(?:फोन|कॉल) (?:करू नका|मत)/i.test(text)) return 'callback';
  if (/^stop[.! ]*$|\b(?:don't call|do not call)\b|कॉल मत|फोन मत|बंद करो|फोन करू नका|कॉल करू नका|કૉલ ન કરો|કોલ ન કરો|அழைக்காதீர்கள்|மீண்டும் அழைக்காதீர்கள்|కాల్ చేయకండి|మళ్లీ కాల్ చేయకండి|ಕರೆ ಮಾಡಬೇಡಿ|ಮತ್ತೆ ಕರೆ ಮಾಡಬೇಡಿ|ফোন করবেন না|কল করবেন না/i.test(text.trim())) return 'optOut';
  return undefined;
}

export function silenceReminder(language: string): string {
  const messages: Record<string, string> = {
    Marathi: 'हॅलो, माझा आवाज येतोय का?', Hindi: 'हेलो, मेरी आवाज़ आ रही है?',
    Gujarati: 'હેલો, મારો અવાજ સંભળાય છે?', Tamil: 'ஹலோ, என் குரல் கேட்கிறதா?',
    Telugu: 'హలో, నా మాట వినిపిస్తుందా?', Kannada: 'ಹಲೋ, ನನ್ನ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿದೆಯೇ?',
    Bengali: 'হ্যালো, আমার কথা শুনতে পাচ্ছেন?',
  };
  return messages[language] ?? 'Hello, can you hear me?';
}

interface VoiceMessage {
  role: 'user' | 'assistant';
  content: string;
}

export class VoiceHistory {
  readonly transcript: VoiceMessage[] = [];
  readonly modelMessages: VoiceMessage[] = [];

  recordAssistant(content: string): void {
    const message = { role: 'assistant' as const, content };
    this.transcript.push(message);
    this.modelMessages.push(message);
  }

  recordCustomer(text: string, accepted: boolean): void {
    const content = text.replace(/\s+/g, ' ').trim().slice(0, 1000);
    if (!content) return;
    const message = { role: 'user' as const, content };
    this.transcript.push(message);
    // A clarification attempt belongs in the transcript, but is not a verified answer.
    if (accepted) this.modelMessages.push(message);
  }
}
