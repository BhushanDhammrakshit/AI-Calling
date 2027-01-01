import { Drawer, SkeletonRows, Tabs } from '../components/InternalUi';
import { useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/formatters';
import InternalLayout from '../components/InternalLayout';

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

interface TestCallRecord {
  id: string;
  transcript: string | null;
  status: string;
  outcome: string | null;
  summary: string | null;
  createdAt: string;
  customer: { customerName: string; mobileNumber: string };
  campaign: { name: string } | null;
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

type CallState = 'idle' | 'connecting' | 'ai_speaking' | 'listening' | 'processing' | 'ended';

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

const callStateLabels: Record<CallState, string> = {
  idle: 'Ready',
  connecting: 'Connecting…',
  ai_speaking: 'AI speaking',
  listening: 'Listening…',
  processing: 'Processing…',
  ended: 'Call ended',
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
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const showHistory = searchParams.get('view') === 'history';
  const [customerId, setCustomerId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [latencyMs, setLatencyMs] = useState(350);
  const [useTelephoneAudio, setUseTelephoneAudio] = useState(true);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [callState, setCallState] = useState<CallState>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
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
  const callStartedAtRef = useRef(0);
  const transcriptRef = useRef<HTMLDivElement | null>(null);

  const customersQuery = useQuery({
    queryKey: ['ai-test-customers'],
    queryFn: loadCustomers,
  });
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const testCallsQuery = useQuery({
    queryKey: ['ai-test-calls'],
    enabled: showHistory,
    queryFn: () => apiRequest<TestCallRecord[]>('/ai-test/calls'),
  });
  const selectedCall = testCallsQuery.data?.find(call => call.id === selectedCallId);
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
      setCallState('listening');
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
        setIsSpeaking(false);
        resumeListening();
        flushPendingCustomerSpeech();
      }
    };
    utterance.onerror = () => {
      if (generation === playbackGenerationRef.current) {
        setIsSpeaking(false);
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
    setIsSpeaking(true);
    setCallState('ai_speaking');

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
          setIsSpeaking(false);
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
    setCallState('processing');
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
      setCallState('listening');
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
    setCallState('processing');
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
      setCallState('listening');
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
    setIsSpeaking(false);
    setIsThinking(false);
    setCallState('ended');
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
      await queryClient.invalidateQueries({ queryKey: ['ai-test-calls'] });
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
    setIsSpeaking(false);
    setIsThinking(false);
    setCallState('idle');
    setElapsedSeconds(0);
    callStartedAtRef.current = 0;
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
    setCallState('connecting');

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
      callStartedAtRef.current = Date.now();
      setElapsedSeconds(0);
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
        setCallState('listening');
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
        setCallState('ended');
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
      setCallState('ended');
    }
  }

  useEffect(() => {
    if (!isSessionActive || !callStartedAtRef.current) return;
    const updateTimer = () => {
      setElapsedSeconds(Math.floor((Date.now() - callStartedAtRef.current) / 1000));
    };
    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [isSessionActive]);

  useEffect(() => {
    const transcript = transcriptRef.current;
    if (!transcript) return;
    transcript.scrollTo({ top: transcript.scrollHeight, behavior: 'smooth' });
  }, [messages, callState, showHistory]);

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
    <InternalLayout>
      <Tabs
        tabs={[
          { value: 'studio', label: 'Live call studio' },
          { value: 'history', label: 'Test call history' },
        ]}
        value={showHistory ? 'history' : 'studio'}
        onChange={(view) => {
          const next = new URLSearchParams(searchParams);
          if (view === 'history') next.set('view', view);
          else next.delete('view');
          if (next.toString() !== searchParams.toString()) setSearchParams(next);
        }}
      />
      {!showHistory ? (
        <div className="mt-6 grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <section className="ai-context-card flex flex-col">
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
              <label className="mt-4 flex grow flex-col text-sm font-medium text-slate-700">Knowledge base
                <textarea
                  className="mt-1 min-h-28 w-full grow rounded-lg border border-slate-300 px-3 py-2"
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

          <section className="voice-call-card" aria-live="polite">
            <div className="voice-call-card__header">
              <div>
                <p className="voice-call-card__eyebrow">Live call studio</p>
                <p className="voice-call-card__description">
                  Customer identity verification is disabled for test calls.
                </p>
                {structured && (
                  <p className="voice-call-card__stage">
                    Stage: <span>{stage}</span> · Intent: {structured.intent}
                  </p>
                )}
              </div>
              <span className={`connection-pill ${isSessionActive ? 'is-connected' : ''}`}>
                <span className="connection-pill__dot" />
                {isSessionActive ? 'CONNECTED' : 'NOT CONNECTED'}
              </span>
            </div>

            <div className="voice-call-card__grid">
              <div className="voice-stage">
                <div
                  className={`voice-orb voice-orb--${callState}`}
                  aria-label={callStateLabels[callState]}
                >
                  <span className="voice-stage__glow" aria-hidden="true" />
                  <span className="voice-orb__ring voice-orb__ring--one" />
                  <span className="voice-orb__ring voice-orb__ring--two" />
                  <span className="voice-orb__surface">
                    <span className="voice-orb__shimmer" />
                    <span className="voice-orb__core">
                      {callState === 'processing' ? (
                        <span className="voice-orb__thinking" aria-hidden="true">
                          <i /><i /><i />
                        </span>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z" />
                        </svg>
                      )}
                    </span>
                  </span>
                </div>

                <div className="voice-status-row">
                  <span className={`voice-status-chip voice-status-chip--${callState}`}>
                    <span className="voice-status-chip__dot" />
                    {callStateLabels[callState]}
                  </span>
                  {isSessionActive && (
                    <span className="voice-timer" aria-label={`Call duration ${elapsedSeconds} seconds`}>
                      {String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:{String(elapsedSeconds % 60).padStart(2, '0')}
                    </span>
                  )}
                </div>

                <div className={`voice-waveform ${callState === 'ai_speaking' || callState === 'listening' ? 'is-active' : ''}`} aria-hidden="true">
                  {Array.from({ length: 9 }, (_, index) => <span key={index} />)}
                </div>

                {partialTranscript && (
                  <p className="voice-partial">“{partialTranscript}”</p>
                )}

                <div className="voice-controls">
                  {!isSessionActive ? (
                    <button
                      className="internal-primary-button w-full disabled:opacity-60"
                      type="button"
                      onClick={() => void startSession()}
                      disabled={!customerId}
                    >
                      Start test call
                    </button>
                  ) : (
                    <button className="voice-end-button" type="button" onClick={stopSession}>
                      End call
                    </button>
                  )}
                  <button
                    className="voice-reset-button"
                    type="button"
                    onClick={resetSession}
                    disabled={!messages.length && !outcome}
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="transcript-card">
                <div className="transcript-card__header">
                  <p>Call transcription</p>
                  <span>{messages.length} {messages.length === 1 ? 'message' : 'messages'}</span>
                </div>
                <div ref={transcriptRef} className="transcript-card__messages">
                  {messages.length === 0 && (
                    <div className="transcript-empty">
                      <span>AI</span>
                      <p>Your conversation will appear here as the call progresses.</p>
                    </div>
                  )}
                  {messages.map((message, index) => (
                    <div key={`${message.role}-${index}`} className={`transcript-message transcript-message--${message.role}`}>
                      <span className="transcript-message__avatar">{message.role === 'user' ? 'YOU' : 'AI'}</span>
                      <div className="transcript-message__bubble">
                        <p>{message.content}</p>
                      </div>
                    </div>
                  ))}
                  {callState === 'processing' && (
                    <div className="transcript-message transcript-message--assistant transcript-message--typing">
                      <span className="transcript-message__avatar">AI</span>
                      <div className="transcript-message__bubble transcript-message__bubble--typing" aria-label="AI is generating a response">
                        <i /><i /><i />
                      </div>
                    </div>
                  )}
                </div>
                {outcome && (
                  <div className="call-outcome">
                    <p>Outcome: {outcome.outcome.replaceAll('_', ' ')}</p>
                    <span>{outcome.summary}</span>
                    {structured?.payment_date && <span>Promised date: {structured.payment_date}</span>}
                    {structured?.payment_reason && <span>Reason: {structured.payment_reason}</span>}
                    {structured?.requires_followup && <strong>Follow-up required</strong>}
                  </div>
                )}
                {error && <p role="alert" className="voice-error">{error}</p>}
              </div>
            </div>
          </section>
        </div>
      ) : (
        <section className="ai-history-card">
          {isSessionActive && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <span role="status">Test call in progress · {callStateLabels[callState]}</span>
              <button className="voice-end-button" type="button" onClick={stopSession}>End call</button>
            </div>
          )}
          <h2 className="font-semibold text-slate-900">Test call history</h2>
          <p className="mt-1 text-sm text-slate-500">Test calls stay here and are excluded from the production call history.</p>
          {testCallsQuery.isLoading && <SkeletonRows label="Loading test calls" />}
          {testCallsQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{testCallsQuery.error.message}</p>}
          {!testCallsQuery.isLoading && testCallsQuery.data?.length === 0 && <p className="mt-4 text-sm text-slate-500">No test calls yet.</p>}
          {testCallsQuery.data && testCallsQuery.data.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr><th className="px-3 py-3">Customer</th><th className="px-3 py-3">Campaign</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Outcome</th><th className="px-3 py-3">Date</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {testCallsQuery.data.map((call) => (
                    <tr key={call.id} className="cursor-pointer hover:bg-blue-50/50" onClick={() => setSelectedCallId(call.id)}>
                      <td className="px-3 py-3">
                        <button type="button" className="font-medium text-blue-700 hover:underline" aria-haspopup="dialog"
                          aria-label={`View conversation with ${call.customer.customerName} on ${formatDateTime(call.createdAt)}`}>
                          {call.customer.customerName}
                        </button>
                        <p className="text-xs text-slate-500">{call.customer.mobileNumber}</p>
                      </td>
                      <td className="px-3 py-3">{call.campaign?.name ?? 'Default payment reminder'}</td>
                      <td className="px-3 py-3">{call.status.replaceAll('_', ' ')}</td>
                      <td className="px-3 py-3">{call.outcome?.replaceAll('_', ' ') ?? '—'}</td>
                      <td className="px-3 py-3">{formatDateTime(call.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Drawer open={!!selectedCall} title="Test call conversation" onClose={() => setSelectedCallId(null)}>
            {selectedCall && (
              <>
                <h3 className="font-semibold">{selectedCall.customer.customerName}</h3>
                <p className="mb-5 text-sm">{formatDateTime(selectedCall.createdAt)}</p>
                <div className="flex flex-col gap-4">
                  {selectedCall.transcript?.trim() ? selectedCall.transcript.trim().split(/\r?\n(?=AI:|Customer:)/).map((turn, index) => {
                    const customer = turn.startsWith('Customer:');
                    const speaker = customer ? 'Customer' : turn.startsWith('AI:') ? 'AI' : 'Transcript';
                    return (
                      <div key={index} className={`transcript-message transcript-message--${customer ? 'user' : 'assistant'}`}>
                        <div className="transcript-message__bubble">
                          <strong className="text-xs">{speaker}</strong>
                          <p className="whitespace-pre-wrap">{turn.replace(/^(AI|Customer):\s*/, '')}</p>
                        </div>
                      </div>
                    );
                  }) : <p className="text-sm">No conversation was recorded for this call.</p>}
                </div>
              </>
            )}
          </Drawer>
        </section>
      )}
    </InternalLayout>
  );
}
