import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';

interface Customer {
  id: string;
  customerName: string;
  mobileNumber: string;
  email: string | null;
  preferredLanguage: string | null;
  contractNumber: string | null;
  contractAmount: string | null;
  pendingAmount: string | null;
  dueDate: string | null;
  paymentStatus: string;
  customerNotes: string | null;
  consentStatus: string | null;
}

interface CustomerList {
  items: Customer[];
  total: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}

interface SpeechRecognitionEventLike {
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const speechRecognitionConstructor = (
  window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
).SpeechRecognition ?? (
  window as typeof window & {
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
).webkitSpeechRecognition;

const speechLanguages: Record<string, string> = {
  Hindi: 'hi-IN',
  Marathi: 'mr-IN',
  English: 'en-IN',
  Gujarati: 'gu-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
  Kannada: 'kn-IN',
  Bengali: 'bn-IN',
};

async function loadCustomers(): Promise<Customer[]> {
  const firstPage = await apiRequest<CustomerList>('/customers?page=1&pageSize=100');
  const pageCount = Math.min(Math.ceil(firstPage.total / 100), 5);
  const remaining = await Promise.all(
    Array.from({ length: Math.max(pageCount - 1, 0) }, (_, index) =>
      apiRequest<CustomerList>(`/customers?page=${index + 2}&pageSize=100`),
    ),
  );
  return [firstPage, ...remaining].flatMap((page) => page.items);
}

export default function AiTestPage() {
  const [customerId, setCustomerId] = useState('');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [status, setStatus] = useState('Ready to start');
  const [latestTranscript, setLatestTranscript] = useState('');
  const [latestReply, setLatestReply] = useState('');
  const [error, setError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const activeAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackGenerationRef = useRef(0);
  const sessionActiveRef = useRef(false);
  const requestInFlightRef = useRef(false);
  const messagesRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([]);

  const customersQuery = useQuery({
    queryKey: ['ai-test-customers'],
    queryFn: loadCustomers,
  });
  const selectedCustomer = useMemo(
    () => (customersQuery.data ?? []).find((customer) => customer.id === customerId),
    [customersQuery.data, customerId],
  );

  const chat = useMutation({
    mutationFn: (nextMessages: Array<{ role: 'user' | 'assistant'; content: string }>) =>
      apiRequest<{ reply: string }>('/ai-test/chat', {
        method: 'POST',
        body: JSON.stringify({ customerId, knowledgeBase, messages: nextMessages }),
      }),
    onSuccess: (result) => {
      messagesRef.current = [...messagesRef.current, { role: 'assistant', content: result.reply }];
      setLatestReply(result.reply);
      setStatus('AI is speaking');
      speak(result.reply);
    },
  });

  function resumeListening() {
    if (
      sessionActiveRef.current &&
      !requestInFlightRef.current &&
      !window.speechSynthesis?.speaking &&
      !activeAudioSourceRef.current
    ) {
      setStatus('Listening...');
      try {
        recognitionRef.current?.start();
      } catch {
        // The recognition service may already be restarting.
      }
    }
  }

  function speakWithBrowser(text: string, language: string, generation: number) {
    if (!('speechSynthesis' in window)) {
      setError('Voice output is not supported by this browser.');
      setStatus('Voice output unavailable');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = 0.95;
    utterance.onend = () => {
      if (generation === playbackGenerationRef.current) {
        resumeListening();
      }
    };
    utterance.onerror = () => {
      if (generation === playbackGenerationRef.current) {
        setError('The AI reply could not be played.');
        setStatus('Voice output failed');
        resumeListening();
      }
    };
    window.speechSynthesis.speak(utterance);
  }

  async function speak(text: string) {
    const language = selectedCustomer?.preferredLanguage ?? 'English';
    const languageCode = speechLanguages[language] ?? 'en-IN';
    const generation = ++playbackGenerationRef.current;
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;

    try {
      const result = await apiRequest<{ audioBase64: string; contentType: string }>('/ai-test/speech', {
        method: 'POST',
        body: JSON.stringify({ text, language }),
      });
      if (generation !== playbackGenerationRef.current || !sessionActiveRef.current) return;

      const audioContext = audioContextRef.current;
      if (!audioContext) throw new Error('Audio playback is unavailable');
      if (audioContext.state === 'suspended') await audioContext.resume();
      const audioBytes = Uint8Array.from(atob(result.audioBase64), (character) => character.charCodeAt(0));
      const audioBuffer = await audioContext.decodeAudioData(audioBytes.buffer);
      if (generation !== playbackGenerationRef.current || !sessionActiveRef.current) return;

      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.destination);
      source.onended = () => {
        if (activeAudioSourceRef.current === source) activeAudioSourceRef.current = null;
        if (generation === playbackGenerationRef.current) resumeListening();
      };
      activeAudioSourceRef.current = source;
      source.start();
      setError('');
    } catch {
      if (generation === playbackGenerationRef.current) {
        speakWithBrowser(text, languageCode, generation);
      }
    }
  }

  async function sendVoiceMessage(text: string) {
    if (!customerId || !text || requestInFlightRef.current) return;
    setError('');
    requestInFlightRef.current = true;
    setIsThinking(true);
    setStatus('AI is thinking...');
    setLatestTranscript(text);
    const nextMessages = [
      ...messagesRef.current.slice(-19),
      { role: 'user' as const, content: text },
    ];
    messagesRef.current = nextMessages;
    try {
      await chat.mutateAsync(nextMessages);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to get an AI reply');
      setStatus('Unable to respond');
    } finally {
      requestInFlightRef.current = false;
      setIsThinking(false);
    }
  }

  function stopSession() {
    playbackGenerationRef.current += 1;
    sessionActiveRef.current = false;
    setIsSessionActive(false);
    setIsListening(false);
    setStatus('Session stopped');
    recognitionRef.current?.stop();
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;
  }

  function resetSession() {
    stopSession();
    messagesRef.current = [];
    setLatestTranscript('');
    setLatestReply('');
    setError('');
    setStatus('Ready to start');
  }

  function startSession() {
    if (!speechRecognitionConstructor) {
      setError('Voice input is not supported by this browser. Use Chrome or Edge.');
      return;
    }
    if (!customerId) {
      setError('Select a customer before starting.');
      return;
    }

    setError('');
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    void audioContextRef.current.resume().catch(() => {
      setError('Audio playback could not be started. Check your browser audio permissions.');
    });
    sessionActiveRef.current = true;
    setIsSessionActive(true);
    setStatus('Starting microphone...');

    const recognition = new speechRecognitionConstructor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = speechLanguages[selectedCustomer?.preferredLanguage ?? 'English'] ?? 'en-IN';
    recognition.onstart = () => {
      setIsListening(true);
      setStatus('Listening...');
    };
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(' ')
        .trim();
      if (transcript) {
        setIsListening(false);
        void sendVoiceMessage(transcript);
      }
    };
    recognition.onerror = (event) => {
      if (event.error === 'aborted' || event.error === 'no-speech') return;
      setError(`Voice input failed: ${event.error}`);
      setStatus('Microphone error');
      sessionActiveRef.current = false;
      setIsSessionActive(false);
      setIsListening(false);
    };
    recognition.onend = () => {
      setIsListening(false);
      resumeListening();
    };
    recognitionRef.current = recognition;
    recognition.start();
  }

  useEffect(() => () => {
    sessionActiveRef.current = false;
    recognitionRef.current?.stop();
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;
    playbackGenerationRef.current += 1;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
  }, []);

  return (
    <main className="min-h-screen bg-slate-100 lg:flex">
      <aside className="bg-slate-950 px-4 py-5 text-white lg:w-64 lg:px-5">
        <div className="flex items-center gap-3 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-500 font-bold">AC</div>
          <div><p className="font-semibold">AI Calling</p><p className="text-xs text-slate-400">Business workspace</p></div>
        </div>
        <nav className="mt-8 grid grid-cols-2 gap-1 lg:grid-cols-1">
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/dashboard">Dashboard</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/customers">Customers</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/campaigns">Campaigns</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/calls">Call history</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/operations">Follow-ups & payments</Link>
          <Link className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white" to="/ai-test">Test AI</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/team">Team</Link>
        </nav>
      </aside>
      <section className="flex-1 p-4 md:p-8">
        <header>
          <p className="text-sm text-slate-500">No calling or phone provider involved</p>
          <h1 className="text-2xl font-bold text-slate-900">Talk to the AI</h1>
          <p className="mt-1 text-sm text-slate-600">Choose a customer, add approved knowledge, and speak with the AI.</p>
        </header>

        <div className="mt-6 grid gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="font-semibold text-slate-900">Conversation context</h2>
              <label className="mt-4 block text-sm font-medium text-slate-700">Customer
                <select
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  value={customerId}
                  onChange={(event) => {
                    setCustomerId(event.target.value);
                    resetSession();
                  }}
                  disabled={customersQuery.isLoading}
                  required
                >
                  <option value="">Select a customer</option>
                  {(customersQuery.data ?? []).map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.customerName} · {customer.mobileNumber}</option>
                  ))}
                </select>
              </label>
              {customersQuery.error && <p role="alert" className="mt-2 text-sm text-red-700">{customersQuery.error.message}</p>}
              {selectedCustomer && (
                <dl className="mt-4 grid gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                  <div><dt className="text-xs text-slate-500">Language</dt><dd>{selectedCustomer.preferredLanguage ?? 'Not set'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Payment status</dt><dd>{selectedCustomer.paymentStatus.replaceAll('_', ' ')}</dd></div>
                  <div><dt className="text-xs text-slate-500">Pending amount</dt><dd>{selectedCustomer.pendingAmount ? `INR ${selectedCustomer.pendingAmount}` : 'Not set'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Due date</dt><dd>{selectedCustomer.dueDate ? new Date(selectedCustomer.dueDate).toLocaleDateString() : 'Not set'}</dd></div>
                  {selectedCustomer.customerNotes && <div><dt className="text-xs text-slate-500">Customer notes</dt><dd>{selectedCustomer.customerNotes}</dd></div>}
                </dl>
              )}
              <label className="mt-4 block text-sm font-medium text-slate-700">Knowledge base
                <textarea
                  className="mt-1 min-h-40 w-full rounded-lg border border-slate-300 px-3 py-2"
                  maxLength={5000}
                  value={knowledgeBase}
                  onChange={(event) => {
                    setKnowledgeBase(event.target.value);
                    resetSession();
                  }}
                  placeholder="Add approved policies, products, FAQs, or call guidance..."
                />
              </label>
              <p className="mt-2 text-xs text-slate-500">{knowledgeBase.length}/5000 characters. The AI uses this text only as context.</p>
            </section>
          </div>

          <section className="flex min-h-[560px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 shadow-sm" aria-live="polite">
            <div className={`grid h-32 w-32 place-items-center rounded-full border-8 ${isListening ? 'border-brand-200 bg-brand-100 animate-pulse' : isThinking ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
              <svg className={`h-14 w-14 ${isListening ? 'text-brand-600' : 'text-slate-500'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z" />
              </svg>
            </div>
            <p className="mt-6 text-lg font-semibold text-slate-900">{status}</p>
            <p className="mt-2 text-center text-sm text-slate-500">
              {isSessionActive ? 'Speak naturally. The AI will answer aloud and continue listening.' : 'Start a voice session to begin.'}
            </p>
            {latestTranscript && (
              <div className="mt-8 w-full max-w-xl rounded-lg bg-slate-50 p-4 text-sm">
                <p className="text-xs font-semibold uppercase text-slate-500">You said</p>
                <p className="mt-1 text-slate-800">{latestTranscript}</p>
              </div>
            )}
            {latestReply && (
              <div className="mt-3 w-full max-w-xl rounded-lg bg-brand-50 p-4 text-sm">
                <p className="text-xs font-semibold uppercase text-brand-700">AI response</p>
                <p className="mt-1 text-slate-800">{latestReply}</p>
              </div>
            )}
            {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
            <div className="mt-8 flex gap-3">
              {!isSessionActive ? (
                <button
                  className="rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
                  type="button"
                  onClick={startSession}
                  disabled={!customerId}
                >
                  Start voice session
                </button>
              ) : (
                <button className="rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white" type="button" onClick={stopSession}>
                  Stop voice session
                </button>
              )}
              <button className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 disabled:opacity-60" type="button" onClick={resetSession} disabled={!latestTranscript && !latestReply}>
                Reset
              </button>
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}
