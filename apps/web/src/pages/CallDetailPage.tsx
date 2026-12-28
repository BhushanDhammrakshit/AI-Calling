import { ReactElement } from 'react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, AudioLines, CalendarClock, CircleAlert, Clock3, Phone, ShieldAlert, UserRound } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { formatDateTime, formatMoney, formatStatus } from '../lib/formatters';
import { formatCallDuration } from '../lib/call-formatters';
import { canViewAIDebug, isViewer } from '../lib/user-role';
import { apiGapPreviewEnabled, callEventPreview, callTranscriptPreview } from '../lib/api-gap-preview';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, DateText, EmptyState, PhoneText, Select, Skeleton, StatusBadge } from '../components/InternalUi';
import { CallRecord } from './CallsPage';

interface CallAiTurn {
  id: string;
  turnNumber: number;
  source: string;
  dialogueStage: string;
  customerInput: string | null;
  structuredResponseJson: string | null;
  spokenResponse: string;
  modelName: string | null;
  generationError: string | null;
  fallbackUsed: boolean;
  createdAt: string;
}

interface TranscriptMessage {
  id: string;
  speaker: 'Customer' | 'PromiseLine AI';
  message: string;
  timestamp?: string;
}

function transcriptMessages(transcript: string | null): TranscriptMessage[] {
  if (!transcript?.trim()) return [];
  return transcript.split(/\r?\n/).map((line, index) => {
    const match = /^(customer|user|ai|assistant|agent)\s*:\s*/i.exec(line);
    const speakerPrefix = match?.[1].toLowerCase();
    const speaker: TranscriptMessage['speaker'] =
      speakerPrefix === 'customer' || speakerPrefix === 'user' ? 'Customer' : 'PromiseLine AI';
    return {
      id: `${index}-${line.slice(0, 12)}`,
      speaker,
      message: match ? line.slice(match[0].length) : line,
    };
  }).filter((message) => message.message.trim());
}

function outcomeIntent(turn: CallAiTurn): string | null {
  if (!turn.structuredResponseJson) return null;
  try {
    const parsed = JSON.parse(turn.structuredResponseJson) as { intent?: unknown; stage?: unknown };
    return typeof parsed.intent === 'string' ? formatStatus(parsed.intent) : typeof parsed.stage === 'string' ? formatStatus(parsed.stage) : null;
  } catch {
    return null;
  }
}

export default function CallDetailPage() {
  const { callId = '' } = useParams();
  const [debugOpen, setDebugOpen] = useState(false);
  const [reviewedInPreview, setReviewedInPreview] = useState(false);
  const [outcomeOverride, setOutcomeOverride] = useState('');
  const [appliedOutcomeOverride, setAppliedOutcomeOverride] = useState('');
  const [previewMessage, setPreviewMessage] = useState('');
  const callQuery = useQuery({
    queryKey: ['calls'],
    queryFn: () => apiRequest<CallRecord[]>('/calls?limit=100'),
  });
  const call = callQuery.data?.find((item) => item.id === callId);
  const debugQuery = useQuery({
    queryKey: ['call-ai-turns', callId],
    queryFn: () => apiRequest<CallAiTurn[]>(`/calls/${encodeURIComponent(callId)}/ai-turns`),
    enabled: debugOpen && canViewAIDebug(),
  });
  const isRestricted = isViewer();

  const timeline: Array<{ label: string; date: string; icon: ReactElement }> = [];
  if (call?.createdAt) timeline.push({ label: 'Call queued', date: call.createdAt, icon: <Clock3 size={15} /> });
  if (call?.initiatedAt) timeline.push({ label: 'Dialing started', date: call.initiatedAt, icon: <AudioLines size={15} /> });
  if (call?.startedAt) timeline.push({ label: 'Call connected', date: call.startedAt, icon: <Phone size={15} /> });
  if (call?.endedAt) timeline.push({ label: 'Call ended', date: call.endedAt, icon: <CircleAlert size={15} /> });
  if (!timeline.length && apiGapPreviewEnabled) {
    timeline.push(...callEventPreview.map((event) => ({
      label: event.label,
      date: event.occurredAt,
      icon: event.label === 'Answered' ? <Phone size={15} /> : event.label === 'Ringing' ? <AudioLines size={15} /> : <CircleAlert size={15} />,
    })));
  }
  const actualTranscript = transcriptMessages(call?.transcript ?? null);
  const transcript: TranscriptMessage[] = actualTranscript.length ? actualTranscript : apiGapPreviewEnabled
    ? callTranscriptPreview.map((message) => ({
      id: message.id,
      speaker: message.speaker,
      message: message.text,
      timestamp: message.occurredAt,
    }))
    : [];

  return (
    <InternalLayout
      active="calls"
      eyebrow="Call details"
      title={call ? call.customer.customerName : 'Call details'}
      description={call?.summary ?? undefined}
      actions={<Link className="internal-secondary-button pl-back-link" to="/calls"><ArrowLeft size={15} /> All calls</Link>}
    >
      {callQuery.isLoading && <div className="pl-detail-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {callQuery.error && <div className="pl-error-banner" role="alert"><span>{callQuery.error.message}</span><button type="button" onClick={() => void callQuery.refetch()}>Try again</button></div>}
      {!callQuery.isLoading && !callQuery.error && !call && <EmptyState title="Call not found" description="This call may be older than the 100 calls returned by the current API." action={<Link className="internal-secondary-button" to="/calls">Back to calls</Link>} />}
      {call && (
        <>
          {apiGapPreviewEnabled && <div className="pl-api-callout"><ShieldAlert size={17} /><p><strong>Development preview data is enabled.</strong> Any sample transcript, timeline events, review state, or outcome override on this page is synthetic and is not saved to the API.</p></div>}
          <section className="pl-call-summary">
            <div className="pl-call-summary__identity">
              <span className="pl-call-avatar"><UserRound size={20} /></span>
              <div><h2>{call.customer.customerName}</h2><p><PhoneText value={call.customer.mobileNumber} masked={isRestricted} /> · {call.campaign?.name ?? 'Quick call'}</p></div>
            </div>
            <div className="pl-call-summary__badges">
              <div><span>Call result</span><StatusBadge value={call.status}>{formatStatus(call.status)}</StatusBadge></div>
              <div><span>Conversation outcome</span>{appliedOutcomeOverride || call.outcomeType || call.outcome ? <StatusBadge value={appliedOutcomeOverride || call.outcomeType || call.outcome || undefined}>{appliedOutcomeOverride ? `${formatStatus(appliedOutcomeOverride)} · preview` : undefined}</StatusBadge> : <StatusBadge value="UNKNOWN">Not captured</StatusBadge>}</div>
              <div><span>Duration</span><strong>{formatCallDuration(call)}</strong></div>
              <div><span>Started</span><strong><DateText value={call.initiatedAt ?? call.createdAt} /></strong></div>
            </div>
          </section>

          <div className="pl-call-detail-grid">
            <div className="pl-call-detail-main">
              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Conversation transcript</h2><p>{transcript.length ? `${transcript.length} messages` : 'Transcript from this call'}</p></div></header>
                {transcript.length ? (
                  <div className="pl-transcript">
                    {transcript.map((message) => (
                      <article key={message.id} className={`pl-transcript__message${message.speaker === 'Customer' ? ' pl-transcript__message--customer' : ''}`}>
                        <span>{message.speaker}{'timestamp' in message && message.timestamp && <time>{formatDateTime(message.timestamp)}</time>}</span><p>{message.message}</p>
                      </article>
                    ))}
                    {actualTranscript.length > 0 && <p className="pl-transcript__note">Per-message timestamps aren’t included in the current API response.</p>}
                    {actualTranscript.length === 0 && apiGapPreviewEnabled && <p className="pl-transcript__note">Synthetic transcript preview — not a recording of this customer.</p>}
                  </div>
                ) : <EmptyState title="No transcript available" description="A transcript will appear here when the call provider returns one." />}
              </Card>

              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Call recording</h2><p>Audio playback</p></div></header>
                <div className="pl-audio-placeholder"><AudioLines size={19} /><span>Recording is not available for this call.</span></div>
              </Card>

              {canViewAIDebug() && (
                <Card className="pl-detail-card">
                  <button className="pl-debug-toggle" type="button" aria-expanded={debugOpen} onClick={() => setDebugOpen((open) => !open)}>
                    <span><ShieldAlert size={16} /> AI debug <small>Restricted details</small></span><span aria-hidden="true">{debugOpen ? '−' : '+'}</span>
                  </button>
                  {debugOpen && (
                    <div className="pl-debug-content">
                      {debugQuery.isLoading && <p>Loading AI turn logs…</p>}
                      {debugQuery.error && <p role="alert" className="text-red-700">{debugQuery.error.message}</p>}
                      {debugQuery.data?.length === 0 && <p>No AI turn logs are available for this call.</p>}
                      {debugQuery.data?.map((turn) => (
                        <article className="pl-debug-turn" key={turn.id}>
                          <div><strong>Turn {turn.turnNumber}</strong><StatusBadge value={turn.source} /><StatusBadge value={turn.dialogueStage} /></div>
                          <p>{turn.modelName ?? 'Rule-based response'}{turn.fallbackUsed ? ' · Fallback used' : ''}</p>
                          {outcomeIntent(turn) && <p>Intent: {outcomeIntent(turn)}</p>}
                          {turn.customerInput && <blockquote>Customer: {turn.customerInput}</blockquote>}
                          <p>{turn.spokenResponse}</p>
                          {turn.generationError && <p className="text-red-700">Error: {turn.generationError}</p>}
                        </article>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>

            <aside className="pl-call-detail-aside">
              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Call summary</h2><p>What happened on this call</p></div></header>
                <dl className="pl-extracted-data">
                  <div><dt>Promised payment date</dt><dd>{call.promisedPaymentDate ? <DateText dateOnly value={call.promisedPaymentDate} /> : 'Not recorded'}</dd></div>
                  <div><dt>Promised amount</dt><dd>{call.commitments?.[0] ? formatMoney(call.commitments[0].amount) : 'Not recorded'}</dd></div>
                  <div><dt>Reason</dt><dd>{call.paymentReason ?? call.followUpReason ?? 'Not recorded'}</dd></div>
                  <div><dt>Follow-up needed</dt><dd>{call.requiresFollowup ? 'Yes' : 'No'}</dd></div>
                </dl>
                {call.summary && <p className="pl-call-summary-text">{call.summary}</p>}
              </Card>

              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Call timeline</h2><p>{apiGapPreviewEnabled && !call?.createdAt && !call?.initiatedAt && !call?.startedAt && !call?.endedAt ? 'Preview-only sample events' : 'Provider event timestamps available from the call record'}</p></div></header>
                {timeline.length ? <ol className="pl-call-timeline">{timeline.map((event) => (
                  <li key={`${event.label}-${event.date}`}><span className="pl-call-timeline__icon">{event.icon}</span><div><strong>{event.label}</strong><DateText value={event.date} /></div></li>
                ))}</ol> : <p className="pl-muted-text pl-timeline-empty">The API hasn’t recorded event timestamps for this call.</p>}
              </Card>

              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Next step</h2><p>Keep this customer moving</p></div></header>
                <div className="pl-call-actions">
                  <Link className="internal-primary-button" to={`/operations?customerId=${encodeURIComponent(call.customer.id)}&callId=${encodeURIComponent(call.id)}`}><CalendarClock size={15} /> Schedule follow-up</Link>
                  <Button variant="secondary" type="button" disabled={!apiGapPreviewEnabled || reviewedInPreview} title={apiGapPreviewEnabled ? 'Preview only; not saved to the API.' : 'The API does not yet support review state.'} onClick={() => { setReviewedInPreview(true); setPreviewMessage('Call marked reviewed in preview only.'); }}>{reviewedInPreview ? 'Reviewed · preview' : 'Mark reviewed'}</Button>
                </div>
                {apiGapPreviewEnabled ? (
                  <form className="pl-call-preview-override" onSubmit={(event) => { event.preventDefault(); setAppliedOutcomeOverride(outcomeOverride); setPreviewMessage(`Outcome set to ${formatStatus(outcomeOverride)} in preview only.`); }}>
                    <label>Preview outcome<Select required value={outcomeOverride} onChange={(event) => setOutcomeOverride(event.target.value)}><option value="">Choose an outcome</option>{['PROMISE_TO_PAY', 'REFUSED', 'CALLBACK_REQUESTED', 'NEEDS_REVIEW', 'PAID'].map((outcome) => <option key={outcome} value={outcome}>{formatStatus(outcome)}</option>)}</Select></label>
                    <Button variant="secondary" type="submit" disabled={!outcomeOverride}>Override outcome (preview)</Button>
                    {previewMessage && <p role="status" className="pl-settings-message">{previewMessage}</p>}
                  </form>
                ) : <p className="pl-action-api-note">Review and outcome updates are not supported by the current API.</p>}
              </Card>
            </aside>
          </div>
        </>
      )}
    </InternalLayout>
  );
}

