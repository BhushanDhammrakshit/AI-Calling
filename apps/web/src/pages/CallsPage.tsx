import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';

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
          <Link className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white" to="/calls">Call history</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/operations">Follow-ups & payments</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/ai-test">Test AI</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/team">Team</Link>
        </nav>
      </aside>
      <section className="flex-1 p-4 md:p-8">
        <header><p className="text-sm text-slate-500">Workspace</p><h1 className="text-2xl font-bold text-slate-900">Call history</h1></header>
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
                    <td className="px-3 py-3">{call.status.replaceAll('_', ' ')}</td>
                    <td className="px-3 py-3">{call.initiatedAt ? new Date(call.initiatedAt).toLocaleString() : '—'}</td>
                    <td className="px-3 py-3">{call.durationSeconds === null ? '—' : `${call.durationSeconds}s`}</td>
                    <td className="px-3 py-3">
                      <p>{call.outcome?.replaceAll('_', ' ') ?? '—'}</p>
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
      </section>
    </main>
  );
}
