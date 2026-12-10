import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

interface DashboardSummary {
  totalCustomers: number;
  totalCalls: number;
  successfulCalls: number;
  failedCalls: number;
  answeredCalls: number;
  pendingCalls: number;
  paymentCommitments: number;
  paymentsAwaitingVerification: number;
  scheduledFollowUps: number;
  totalPendingAmount: string;
  callingSuccessRate: number;
  monthlyUsage: number;
}

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary'),
  });

  return (
    <main className="min-h-screen bg-slate-100 lg:flex">
      <aside className="bg-slate-950 px-4 py-5 text-white lg:w-64 lg:px-5">
        <div className="flex items-center gap-3 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-500 font-bold">AC</div>
          <div><p className="font-semibold">AI Calling</p><p className="text-xs text-slate-400">Business workspace</p></div>
        </div>
        <nav className="mt-8 grid grid-cols-2 gap-1 lg:grid-cols-1">
          <Link className="rounded-lg bg-brand-600 px-3 py-2 text-left text-sm text-white" to="/dashboard">Dashboard</Link>
          <Link className="rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-900" to="/customers">Customers</Link>
          <Link className="rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-900" to="/campaigns">Campaigns</Link>
          <Link className="rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-900" to="/calls">Call history</Link>
          <Link className="rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-900" to="/operations">Follow-ups & payments</Link>
          <Link className="rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-900" to="/team">Team</Link>
        </nav>
      </aside>
      <section className="flex-1 p-4 md:p-8">
        <header className="flex items-center justify-between">
          <div><p className="text-sm text-slate-500">Overview</p><h1 className="text-2xl font-bold text-slate-900">Dashboard</h1></div>
          <button className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">Last 30 days</button>
        </header>
        {isLoading && <div className="mt-8 text-slate-500">Loading dashboard...</div>}
        {error && <div className="mt-8 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">Unable to load dashboard. Sign in or verify the API is running.</div>}
        {data && (
          <>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Total customers', data.totalCustomers],
                ['Total calls', data.totalCalls],
                ['Successful calls', data.successfulCalls],
                ['Pending calls', data.pendingCalls],
                ['Payment commitments', data.paymentCommitments],
                ['Awaiting verification', data.paymentsAwaitingVerification],
                ['Scheduled follow-ups', data.scheduledFollowUps],
                ['Calling success rate', `${data.callingSuccessRate}%`],
              ].map(([label, value]) => (
                <article key={String(label)} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <p className="text-sm text-slate-500">{label}</p>
                  <p className="mt-2 text-3xl font-bold text-slate-900">{value}</p>
                </article>
              ))}
            </div>
            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="font-semibold text-slate-900">Call activity</h2>
              <div className="mt-6 grid h-56 place-items-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500">
                Analytics available after call data is recorded in Phase 5
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
