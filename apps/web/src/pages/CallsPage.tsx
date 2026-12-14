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
                      {call.summary || call.transcript ? (
                        <details>
                          <summary className="cursor-pointer font-medium text-brand-700">View details</summary>
                          <div className="mt-2 min-w-72 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                            {call.summary && <p><strong>Summary:</strong> {call.summary}</p>}
                            {call.transcript && <p className="mt-2"><strong>Transcript:</strong>{'\n'}{call.transcript}</p>}
                          </div>
                        </details>
                      ) : '—'}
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
