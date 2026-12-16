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

const supportedSttLanguages = new Set([
  'as-IN', 'bn-IN', 'brx-IN', 'doi-IN', 'en-IN', 'gu-IN', 'hi-IN',
  'kn-IN', 'kok-IN', 'ks-IN', 'mai-IN', 'ml-IN', 'mni-IN', 'mr-IN',
  'ne-IN', 'or-IN', 'pa-IN', 'sa-IN', 'sat-IN', 'sd-IN', 'ta-IN',
  'te-IN', 'ur-IN',
]);

const shortValidAnswers = /^(?:ok|okay|yes|yeah|yep|no|speaking|correct|हो|होय|हां|हाँ|नाही|नाय|બરાબર|ஆம்|అవును|ಹೌದು|হ্যাঁ)$/i;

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

export function classifyIdentityResponse(text: string): 'affirmative' | 'question' | 'wrong_person' | 'unclear' {
  const normalized = text.trim().toLocaleLowerCase();
  if (/\b(who|calling|company|business)\b|कौन|कौन बोल|किसकी तरफ|कुठून|कोण बोल|कोणाचा फोन|કોણ|யார்|ఎవరు|ಯಾರು|কে বল/i.test(normalized)) {
    return 'question';
  }
  if (/\b(yes|yeah|yep|speaking|that's me|this is|correct|right person)\b|होय|हां|हाँ|मी बोलतो|मी बोलते|हो मी|હા|ஆம்|అవును|ಹೌದು|হ্যাঁ/i.test(normalized)) {
    return 'affirmative';
  }
  if (/\b(wrong number|not [a-z]+|not me|wrong person)\b|गलत नंबर|चुकीचा नंबर|चुकीचा माणूस|ખોટો નંબર|தவறான எண்|తప్పు నంబర్|ತಪ್ಪು ನಂಬರ್/i.test(normalized)) {
    return 'wrong_person';
  }
  return 'unclear';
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
