import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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

interface Campaign {
  id: string;
  name: string;
  script: string;
  language: string;
  status: string;
}

interface CustomerList {
  items: Customer[];
  total: number;
}

interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface StartResult {
  callId: string;
  greeting: string;
  language: string;
  script: string;
  stage: string;
  structured: StructuredResult;
  silenceTimeoutMs: number;
}

interface FinishResult {
  outcomeType: string;
  outcome: string;
  summary: string;
}

interface StructuredResult {
  speech_text: string;
  intent: string;
  next_stage?: string;
  payment_date: string | null;
  payment_reason: string | null;
  call_status: string;
  next_action: 'continue' | 'wait' | 'end_call';
  requires_followup: boolean;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}

interface SpeechRecognitionEventLike {
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
  readonly resultIndex: number;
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

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export default function AiTestPage() {
  const [customerId, setCustomerId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [latencyMs, setLatencyMs] = useState(350);
  const [useTelephoneAudio, setUseTelephoneAudio] = useState(true);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [status, setStatus] = useState('Ready to start');
  const [partialTranscript, setPartialTranscript] = useState('');
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [outcome, setOutcome] = useState<FinishResult | null>(null);
  const [stage, setStage] = useState('GREETING');
  const [structured, setStructured] = useState<StructuredResult | null>(null);
  const [error, setError] = useState('');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const activeAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackGenerationRef = useRef(0);
  const sessionActiveRef = useRef(false);
  const requestInFlightRef = useRef(false);
  const requestControllerRef = useRef<AbortController | null>(null);
  const pendingCustomerSpeechRef = useRef<string[]>([]);
  const callIdRef = useRef('');
  const languageRef = useRef('English');
  const messagesRef = useRef<ConversationMessage[]>([]);
  const silenceTimerRef = useRef<number | undefined>(undefined);
  const silenceTimeoutMsRef = useRef(8000);

  const customersQuery = useQuery({
    queryKey: ['ai-test-customers'],
    queryFn: loadCustomers,
  });
  const campaignsQuery = useQuery({
    queryKey: ['ai-test-campaigns'],
    queryFn: () => apiRequest<Campaign[]>('/campaigns'),
  });
  const selectedCustomer = useMemo(
    () => (customersQuery.data ?? []).find((customer) => customer.id === customerId),
    [customersQuery.data, customerId],
  );
  const selectedCampaign = useMemo(
    () => (campaignsQuery.data ?? []).find((campaign) => campaign.id === campaignId),
    [campaignsQuery.data, campaignId],
  );

  function updateMessages(nextMessages: ConversationMessage[]) {
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
  }

  function resumeListening() {
    if (
      sessionActiveRef.current &&
      !requestInFlightRef.current &&
      !window.speechSynthesis?.speaking &&
      !activeAudioSourceRef.current
    ) {
      setStatus('Listening...');
      setIsListening(true);
      try {
        recognitionRef.current?.start();
      } catch {
        // The recognition service may already be running.
      }
    }
  }

  function clearSilenceTimer() {
    if (silenceTimerRef.current !== undefined) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = undefined;
    }
  }

  function scheduleSilenceTimer() {
    clearSilenceTimer();
    silenceTimerRef.current = window.setTimeout(() => {
      if (sessionActiveRef.current && !requestInFlightRef.current) {
        void sendSilence();
      }
    }, silenceTimeoutMsRef.current);
  }

  function flushPendingCustomerSpeech() {
    if (
      !sessionActiveRef.current ||
      requestInFlightRef.current ||
      activeAudioSourceRef.current ||
      window.speechSynthesis?.speaking
    ) {
      return;
    }
    const text = pendingCustomerSpeechRef.current.splice(0).join(' ').trim();
    if (text) void sendVoiceMessage(text);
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
        flushPendingCustomerSpeech();
      }
    };
    utterance.onerror = () => {
      if (generation === playbackGenerationRef.current) {
        setError('The AI reply could not be played.');
        setStatus('Voice output failed');
        resumeListening();
        flushPendingCustomerSpeech();
      }
    };
    window.speechSynthesis.speak(utterance);
  }

  async function speak(text: string, language: string, onEnded?: () => void) {
    const generation = ++playbackGenerationRef.current;
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;
    setStatus('AI is speaking');

    try {
      const result = await apiRequest<{ audioBase64: string; contentType: string }>('/ai-test/speech', {
        method: 'POST',
        body: JSON.stringify({ text, language }),
      });
      if (generation !== playbackGenerationRef.current || !sessionActiveRef.current) return;

      await wait(latencyMs);
      if (generation !== playbackGenerationRef.current || !sessionActiveRef.current) return;

      const audioContext = audioContextRef.current;
      if (!audioContext) throw new Error('Audio playback is unavailable');
      if (audioContext.state === 'suspended') await audioContext.resume();
      const audioBytes = Uint8Array.from(atob(result.audioBase64), (character) => character.charCodeAt(0));
      const audioBuffer = await audioContext.decodeAudioData(audioBytes.buffer);
      if (generation !== playbackGenerationRef.current || !sessionActiveRef.current) return;

      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      const destination = audioContext.destination;
      if (useTelephoneAudio) {
        const telephoneFilter = audioContext.createBiquadFilter();
        telephoneFilter.type = 'lowpass';
        telephoneFilter.frequency.value = 3400;
        telephoneFilter.Q.value = 0.7;
        source.connect(telephoneFilter);
        telephoneFilter.connect(destination);
      } else {
        source.connect(destination);
      }
      source.onended = () => {
        if (activeAudioSourceRef.current === source) activeAudioSourceRef.current = null;
        if (generation === playbackGenerationRef.current) {
          onEnded?.();
          if (!onEnded) {
            resumeListening();
            flushPendingCustomerSpeech();
          }
        }
      };
      activeAudioSourceRef.current = source;
      source.start();
      setError('');
    } catch {
      if (generation === playbackGenerationRef.current) {
        speakWithBrowser(text, speechLanguages[language] ?? 'en-IN', generation);
      }
    }
  }

  async function handleAiResult(result: { reply: string; stage: string; structured: StructuredResult }) {
    setStage(result.stage);
    setStructured(result.structured);
    const withReply = [...messagesRef.current, { role: 'assistant' as const, content: result.reply }];
    updateMessages(withReply);
    requestInFlightRef.current = false;
    setIsThinking(false);
    await speak(result.reply, languageRef.current, () => {
      if (result.structured.next_action === 'end_call') {
        void finishSession();
      } else {
        resumeListening();
        flushPendingCustomerSpeech();
        scheduleSilenceTimer();
      }
    });
  }

  async function sendVoiceMessage(text: string) {
    if (!customerId || !callIdRef.current || !text || requestInFlightRef.current) return;
    const generation = playbackGenerationRef.current;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    requestInFlightRef.current = true;
    setIsThinking(true);
    setStatus('AI is thinking...');
    setError('');

    const nextMessages = [...messagesRef.current, { role: 'user' as const, content: text }];
    updateMessages(nextMessages);

    try {
      if (generation !== playbackGenerationRef.current) return;

      const result = await apiRequest<{ reply: string; optOut?: boolean; stage: string; structured: StructuredResult }>('/ai-test/chat', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          callId: callIdRef.current,
          customerId,
          knowledgeBase,
          messages: nextMessages,
        }),
      });
      if (generation !== playbackGenerationRef.current || !sessionActiveRef.current) return;

      await handleAiResult(result);
    } catch (caught) {
      if (controller.signal.aborted || generation !== playbackGenerationRef.current) return;
      setError(caught instanceof Error ? caught.message : 'Unable to get an AI reply');
      setStatus('Unable to respond');
    } finally {
      if (generation === playbackGenerationRef.current) {
        requestInFlightRef.current = false;
        requestControllerRef.current = null;
        setIsThinking(false);
      }

    }
  }

  async function sendSilence() {
    if (!customerId || !callIdRef.current || requestInFlightRef.current) return;
    clearSilenceTimer();
    requestInFlightRef.current = true;
    setIsThinking(true);
    setStatus('Waiting for customer...');
    const controller = new AbortController();
    requestControllerRef.current = controller;
    try {
      const result = await apiRequest<{ reply: string; stage: string; structured: StructuredResult }>('/ai-test/chat', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          callId: callIdRef.current,
          customerId,
          knowledgeBase,
          silence: true,
          messages: [...messagesRef.current, { role: 'user', content: 'No customer response was captured.' }],
        }),
      });
      await handleAiResult(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to process silence');
      setStatus('Unable to respond');
      requestInFlightRef.current = false;
      setIsThinking(false);
    }
  }

  async function finishSession() {
    if (!callIdRef.current) return;
    clearSilenceTimer();
    const callId = callIdRef.current;
    playbackGenerationRef.current += 1;
    sessionActiveRef.current = false;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    requestInFlightRef.current = false;
    pendingCustomerSpeechRef.current = [];
    setIsSessionActive(false);
    setIsListening(false);
    setIsThinking(false);
    setStatus('Finalizing call...');
    recognitionRef.current?.stop();
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;

    try {
      const result = await apiRequest<FinishResult>('/ai-test/finish', {
        method: 'POST',
        body: JSON.stringify({
          callId,
          messages: messagesRef.current,
        }),
      });
      setOutcome(result);
      setStatus('Call completed');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The test call could not be finalized');
      setStatus('Call ended with an error');
    } finally {
      callIdRef.current = '';
    }
  }

  function stopSession() {
    void finishSession();
  }

  function resetSession() {
    playbackGenerationRef.current += 1;
    sessionActiveRef.current = false;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    pendingCustomerSpeechRef.current = [];
    clearSilenceTimer();
    callIdRef.current = '';
    recognitionRef.current?.stop();
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;
    updateMessages([]);
    pendingCustomerSpeechRef.current = [];
    setPartialTranscript('');
    setOutcome(null);
    setStage('GREETING');
    setStructured(null);
    setError('');
    setIsSessionActive(false);
    setIsListening(false);
    setIsThinking(false);
    setStatus('Ready to start');
  }

  async function startSession() {
    if (!speechRecognitionConstructor) {
      setError('Voice input is not supported by this browser. Use Chrome or Edge.');
      return;
    }
    if (!customerId) {
      setError('Select a customer before starting.');
      return;
    }

    setError('');
    setOutcome(null);
    updateMessages([]);
    setStatus('Connecting test call...');

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    await audioContextRef.current.resume().catch(() => {
      setError('Audio playback could not be started. Check your browser audio permissions.');
    });

    try {
      const result = await apiRequest<StartResult>('/ai-test/start', {
        method: 'POST',
        body: JSON.stringify({
          customerId,
          campaignId: campaignId || undefined,
          knowledgeBase,
          latencyMs,
        }),
      });
      callIdRef.current = result.callId;
      languageRef.current = result.language;
      silenceTimeoutMsRef.current = result.silenceTimeoutMs;
      sessionActiveRef.current = true;
      setIsSessionActive(true);
      setStage(result.stage);
      setStructured(result.structured);
      setStatus('Call connected');

      const recognition = new speechRecognitionConstructor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = speechLanguages[result.language] ?? 'en-IN';
      recognition.onstart = () => {
        setIsListening(true);
        setStatus('Listening...');
      };
      recognition.onresult = (event) => {
        clearSilenceTimer();
        let partial = '';
        let finalText = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const resultItem = event.results[index];
          const text = resultItem[0].transcript.trim();
          if (resultItem.isFinal) finalText += `${text} `;
          else partial += `${text} `;
        }
        setPartialTranscript(partial.trim());
        if (finalText.trim()) {
          setPartialTranscript('');
          setIsListening(false);
          const text = finalText.trim();
          if (activeAudioSourceRef.current || window.speechSynthesis?.speaking) {
            pendingCustomerSpeechRef.current.push(text);
            setStatus('AI is speaking...');
          } else {
            void sendVoiceMessage(text);
          }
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

      const withGreeting = [{ role: 'assistant' as const, content: result.greeting }];
      updateMessages(withGreeting);
      await speak(result.greeting, result.language, () => {
        resumeListening();
        scheduleSilenceTimer();
      });
    } catch (caught) {
      sessionActiveRef.current = false;
      setIsSessionActive(false);
      setError(caught instanceof Error ? caught.message : 'Unable to start the test call');
      setStatus('Connection failed');
    }
  }

  useEffect(() => () => {
    sessionActiveRef.current = false;
    recognitionRef.current?.stop();
    window.speechSynthesis?.cancel();
    activeAudioSourceRef.current?.stop();
    activeAudioSourceRef.current = null;
    requestControllerRef.current?.abort();
    pendingCustomerSpeechRef.current = [];
    clearSilenceTimer();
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
          <p className="text-sm text-slate-500">Realistic browser call simulation</p>
          <h1 className="text-2xl font-bold text-slate-900">Test the AI call</h1>
          <p className="mt-1 text-sm text-slate-600">Use a campaign, speak naturally, interrupt the AI, and review the persisted call outcome.</p>
        </header>

        <div className="mt-6 grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="font-semibold text-slate-900">Call context</h2>
              <label className="mt-4 block text-sm font-medium text-slate-700">Customer
                <select
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  value={customerId}
                  onChange={(event) => {
                    setCustomerId(event.target.value);
                    resetSession();
                  }}
                  disabled={customersQuery.isLoading || isSessionActive}
                  required
                >
                  <option value="">Select a customer</option>
                  {(customersQuery.data ?? []).map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.customerName} · {customer.mobileNumber}</option>
                  ))}
                </select>
              </label>
              <label className="mt-4 block text-sm font-medium text-slate-700">Campaign
                <select
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  value={campaignId}
                  onChange={(event) => {
                    setCampaignId(event.target.value);
                    resetSession();
                  }}
                  disabled={campaignsQuery.isLoading || isSessionActive}
                >
                  <option value="">Use default payment reminder</option>
                  {(campaignsQuery.data ?? []).map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>{campaign.name} · {campaign.language}</option>
                  ))}
                </select>
              </label>
              {selectedCustomer && (
                <dl className="mt-4 grid gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                  <div><dt className="text-xs text-slate-500">Language</dt><dd>{selectedCampaign?.language ?? selectedCustomer.preferredLanguage ?? 'Not set'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Consent</dt><dd>{selectedCustomer.consentStatus ?? 'Not recorded'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Payment status</dt><dd>{selectedCustomer.paymentStatus.replaceAll('_', ' ')}</dd></div>
                  <div><dt className="text-xs text-slate-500">Pending amount</dt><dd>{selectedCustomer.pendingAmount ? `INR ${selectedCustomer.pendingAmount}` : 'Not set'}</dd></div>
                </dl>
              )}
              {selectedCampaign && (
                <div className="mt-4 rounded-lg border border-slate-200 p-3 text-xs text-slate-600">
                  <p className="font-semibold text-slate-700">Campaign script</p>
                  <p className="mt-1 whitespace-pre-wrap">{selectedCampaign.script}</p>
                </div>
              )}
              <label className="mt-4 block text-sm font-medium text-slate-700">Knowledge base
                <textarea
                  className="mt-1 min-h-28 w-full rounded-lg border border-slate-300 px-3 py-2"
                  maxLength={5000}
                  value={knowledgeBase}
                  onChange={(event) => {
                    setKnowledgeBase(event.target.value);
                    resetSession();
                  }}
                  disabled={isSessionActive}
                  placeholder="Add approved policies, products, FAQs, or call guidance..."
                />
              </label>
              <label className="mt-4 block text-sm font-medium text-slate-700">
                Simulated network latency: {latencyMs} ms
                <input
                  className="mt-2 w-full"
                  type="range"
                  min="0"
                  max="3000"
                  step="50"
                  value={latencyMs}
                  disabled={isSessionActive}
                  onChange={(event) => setLatencyMs(Number(event.target.value))}
                />
              </label>
              <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={useTelephoneAudio}
                  disabled={isSessionActive}
                  onChange={(event) => setUseTelephoneAudio(event.target.checked)}
                />
                Apply telephone-band audio filtering
              </label>
            </section>
          </div>

          <section className="flex min-h-[620px] flex-col rounded-xl border border-slate-200 bg-white p-6 shadow-sm" aria-live="polite">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Call lifecycle</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">{status}</p>
                <p className="mt-1 text-sm text-slate-500">
                  Customer identity verification is disabled for test calls.
                </p>
                {structured && (
                  <p className="mt-2 text-xs text-slate-500">
                    Stage: <span className="font-semibold text-slate-700">{stage}</span> · Intent: {structured.intent}
                  </p>
                )}
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${isSessionActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                {isSessionActive ? 'IN PROGRESS' : 'NOT CONNECTED'}
              </span>
            </div>

            <div className="mt-6 flex flex-1 flex-col items-center">
              <div className={`grid h-28 w-28 place-items-center rounded-full border-8 ${isListening ? 'border-brand-200 bg-brand-100 animate-pulse' : isThinking ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
                <svg className={`h-12 w-12 ${isListening ? 'text-brand-600' : 'text-slate-500'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z" />
                </svg>
              </div>
              {partialTranscript && (
                <p className="mt-4 max-w-xl text-center text-sm italic text-slate-500">Partial: {partialTranscript}</p>
              )}
              <div className="mt-6 max-h-72 w-full max-w-2xl space-y-3 overflow-y-auto">
                {messages.map((message, index) => (
                  <div key={`${message.role}-${index}`} className={`rounded-lg p-4 text-sm ${message.role === 'user' ? 'ml-12 bg-slate-100' : 'mr-12 bg-brand-50'}`}>
                    <p className="text-xs font-semibold uppercase text-slate-500">{message.role === 'user' ? 'Customer' : 'AI'}</p>
                    <p className="mt-1 text-slate-800">{message.content}</p>
                  </div>
                ))}
              </div>
              {outcome && (
                <div className="mt-5 w-full max-w-2xl rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm">
                  <p className="font-semibold text-emerald-900">Outcome: {outcome.outcome.replaceAll('_', ' ')}</p>
                  <p className="mt-1 text-emerald-800">{outcome.summary}</p>
                  {structured?.payment_date && <p className="mt-1 text-emerald-800">Promised date: {structured.payment_date}</p>}
                  {structured?.payment_reason && <p className="mt-1 text-emerald-800">Reason: {structured.payment_reason}</p>}
                  {structured?.requires_followup && <p className="mt-1 font-medium text-emerald-900">Follow-up required</p>}
                </div>
              )}
              {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
            </div>

            <div className="mt-6 flex justify-center gap-3">
              {!isSessionActive ? (
                <button
                  className="rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
                  type="button"
                  onClick={() => void startSession()}
                  disabled={!customerId}
                >
                  Start test call
                </button>
              ) : (
                <button className="rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white" type="button" onClick={stopSession}>
                  End test call
                </button>
              )}
              <button
                className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 disabled:opacity-60"
                type="button"
                onClick={resetSession}
                disabled={!messages.length && !outcome}
              >
                Reset
              </button>
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}
