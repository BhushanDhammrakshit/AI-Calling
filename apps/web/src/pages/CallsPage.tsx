import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import InternalLayout from '../components/InternalLayout';
import { StatusPill, statusTone } from '../components/InternalUi';

interface CallRecord {
  id: string;
  status: string;
  outcome: string | null;
  outcomeType: string | null;
  outcomeAt: string | null;
  summary: string | null;
  transcript: string | null;
  initiatedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  customer: { customerName: string; mobileNumber: string };
  campaign: { name: string } | null;
}

interface CallAiTurn {
  id: string;
  turnNumber: number;
  source: 'MODEL' | 'PREPARED' | 'RULE' | 'FALLBACK';
  dialogueStage: string;
  customerInput: string | null;
  promptContextJson: string | null;
  systemPrompt: string | null;
  requestMessagesJson: string | null;
  modelAttemptsJson: string | null;
  structuredResponseJson: string | null;
  spokenResponse: string;
  modelName: string | null;
  modelConfigJson: string | null;
  generationError: string | null;
  fallbackUsed: boolean;
  createdAt: string;
}

function formatJson(value: string | null): string | null {
  if (!value) return null;
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function CallArtifacts({ call }: { call: CallRecord }) {
  const [isOpen, setIsOpen] = useState(false);
  const turnsQuery = useQuery({
    queryKey: ['call-ai-turns', call.id],
    queryFn: () => apiRequest<CallAiTurn[]>(`/calls/${encodeURIComponent(call.id)}/ai-turns`),
    enabled: isOpen,
  });

  return (
    <details onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium text-brand-700">View details</summary>
      <div className="mt-2 min-w-72 space-y-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
        {call.summary && <p><strong>Summary:</strong> {call.summary}</p>}
        {call.transcript && <p><strong>Transcript:</strong>{'\n'}{call.transcript}</p>}
        <section>
          <h4 className="font-semibold text-slate-900">AI prompt and response log</h4>
          {turnsQuery.isLoading && <p className="mt-2">Loading turn logs...</p>}
          {turnsQuery.error && <p role="alert" className="mt-2 text-red-700">{turnsQuery.error.message}</p>}
          {turnsQuery.data?.length === 0 && <p className="mt-2">No AI turn logs are available for this call.</p>}
          <div className="mt-2 space-y-2">
            {turnsQuery.data?.map((turn) => (
              <article key={turn.id} className="rounded border border-slate-200 bg-white p-3">
                <p className="font-semibold text-slate-900">
                  Turn {turn.turnNumber}: {turn.source.replaceAll('_', ' ')} · {turn.dialogueStage.replaceAll('_', ' ')}
                </p>
                <p className="mt-1 text-slate-500">{new Date(turn.createdAt).toLocaleString()}</p>
                {turn.customerInput && <p className="mt-2"><strong>Customer input:</strong> {turn.customerInput}</p>}
                {turn.modelName && <p className="mt-2"><strong>Model:</strong> {turn.modelName}</p>}
                {turn.fallbackUsed && <p className="mt-2 text-amber-700">Fallback response used.</p>}
                {turn.generationError && <p className="mt-2 text-red-700"><strong>Generation error:</strong> {turn.generationError}</p>}
                {turn.modelConfigJson && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium">Model request settings</summary>
                    <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2">{formatJson(turn.modelConfigJson)}</pre>
                  </details>
                )}
                {turn.promptContextJson && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium">Prompt-building context</summary>
                    <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2">{formatJson(turn.promptContextJson)}</pre>
                  </details>
                )}
                {turn.systemPrompt && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium">
                      {turn.modelConfigJson ? 'Exact system prompt used in request' : 'System prompt prepared (no request made)'}
                    </summary>
                    <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2">{turn.systemPrompt}</pre>
                  </details>
                )}
                {turn.requestMessagesJson && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium">
                      {turn.modelConfigJson ? 'Model request messages (request attempted)' : 'Prepared prompt messages (request not attempted)'}
                    </summary>
                    <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2">{formatJson(turn.requestMessagesJson)}</pre>
                  </details>
                )}
                {turn.modelAttemptsJson && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium">Raw model output and attempts</summary>
                    <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2">{formatJson(turn.modelAttemptsJson)}</pre>
                  </details>
                )}
                {turn.structuredResponseJson && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium">Structured model response</summary>
                    <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2">{formatJson(turn.structuredResponseJson)}</pre>
                  </details>
                )}
                <p className="mt-2"><strong>Response spoken:</strong> {turn.spokenResponse}</p>
                {!turn.systemPrompt && <p className="mt-1 text-slate-500">No system prompt was sent for this prepared or rule-based response.</p>}
              </article>
            ))}
          </div>
        </section>
      </div>
    </details>
  );
}

export default function CallsPage() {
  const query = useQuery({
    queryKey: ['calls'],
    queryFn: () => apiRequest<CallRecord[]>('/calls?limit=100'),
    refetchInterval: 10_000,
  });

  return (
    <InternalLayout active="calls" eyebrow="Activity" title="Call history">
        {query.isLoading && <p className="mt-6 text-sm text-slate-500">Loading calls...</p>}
        {query.error && <p role="alert" className="mt-6 text-sm text-red-700">{query.error.message}</p>}
        {query.data?.length === 0 && <p className="mt-6 text-sm text-slate-500">No calls yet. Create and manually start a campaign to place calls.</p>}
        {query.data && query.data.length > 0 && (
          <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr><th className="px-3 py-3">Customer</th><th className="px-3 py-3">Campaign</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Started</th><th className="px-3 py-3">Duration</th><th className="px-3 py-3">Outcome</th><th className="px-3 py-3">Artifacts</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {query.data.map((call) => (
                  <tr key={call.id}>
                    <td className="px-3 py-3"><p className="font-medium text-slate-900">{call.customer.customerName}</p><p className="text-xs text-slate-500">{call.customer.mobileNumber}</p></td>
                    <td className="px-3 py-3">{call.campaign?.name ?? 'Manual call'}</td>
                    <td className="px-3 py-3"><StatusPill tone={statusTone(call.status)}>{call.status.replaceAll('_', ' ')}</StatusPill></td>
                    <td className="px-3 py-3">{call.initiatedAt ? new Date(call.initiatedAt).toLocaleString() : '—'}</td>
                    <td className="px-3 py-3">{call.durationSeconds === null ? '—' : `${call.durationSeconds}s`}</td>
                    <td className="px-3 py-3">
                      {call.outcome ? <StatusPill tone={statusTone(call.outcome)}>{call.outcome.replaceAll('_', ' ')}</StatusPill> : '—'}
                      {call.outcomeAt && <p className="text-xs text-slate-500">{new Date(call.outcomeAt).toLocaleString()}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <CallArtifacts call={call} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </InternalLayout>
  );
}
