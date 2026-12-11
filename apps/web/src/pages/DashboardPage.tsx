import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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

interface CallAnalytics {
  daily: Array<{ date: string; calls: number; completed: number; failed: number }>;
  statusCounts: Record<string, number>;
  outcomeCounts: Record<string, number>;
  successRate: number;
  answerRate: number;
  averageDurationSeconds: number;
  providerCallHealth: { status: string; failureRate: number; failedCalls: number; totalCalls: number };
  campaignPerformance: Array<{
    id: string;
    name: string;
    status: string;
    recipients: number;
    completedCalls: number;
    failedCalls: number;
    successRate: number;
  }>;
}

interface PaymentAnalytics {
  statusCounts: Record<string, number>;
  paidAmount: number;
  pendingAmountCommitted: number;
  customerPendingAmount: number;
  overdueCommitments: number;
  overdueFollowUps: number;
  upcomingFollowUps: number;
  monthly: Array<{ month: string; commitments: number; amount: number; paid: number }>;
}

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary'),
  });
  const callAnalyticsQuery = useQuery({
    queryKey: ['dashboard-call-analytics'],
    queryFn: () => apiRequest<CallAnalytics>('/dashboard/call-analytics'),
  });
  const paymentAnalyticsQuery = useQuery({
    queryKey: ['dashboard-payment-analytics'],
    queryFn: () => apiRequest<PaymentAnalytics>('/dashboard/payment-analytics'),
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
          <Link className="rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-900" to="/ai-test">Test AI</Link>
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
            {callAnalyticsQuery.data && (
              <>
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                  <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">Answer rate</p>
                    <p className="mt-2 text-3xl font-bold text-slate-900">{callAnalyticsQuery.data.answerRate}%</p>
                  </article>
                  <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">Average duration</p>
                    <p className="mt-2 text-3xl font-bold text-slate-900">{callAnalyticsQuery.data.averageDurationSeconds}s</p>
                  </article>
                  <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">Provider call health</p>
                    <p className={`mt-2 text-3xl font-bold ${callAnalyticsQuery.data.providerCallHealth.status === 'HEALTHY' ? 'text-emerald-700' : callAnalyticsQuery.data.providerCallHealth.status === 'DEGRADED' ? 'text-amber-700' : 'text-red-700'}`}>
                      {callAnalyticsQuery.data.providerCallHealth.status}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{callAnalyticsQuery.data.providerCallHealth.failureRate}% failure rate</p>
                  </article>
                </div>

                <div className="mt-6 grid gap-6 xl:grid-cols-2">
                  <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h2 className="font-semibold text-slate-900">Call activity · last 30 days</h2>
                    <div className="mt-6 h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={callAnalyticsQuery.data.daily}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(5)} />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Line type="monotone" dataKey="calls" stroke="#2563eb" strokeWidth={2} />
                          <Line type="monotone" dataKey="completed" stroke="#059669" strokeWidth={2} />
                          <Line type="monotone" dataKey="failed" stroke="#dc2626" strokeWidth={2} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h2 className="font-semibold text-slate-900">Call outcomes</h2>
                    <div className="mt-6 h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={Object.entries(callAnalyticsQuery.data.outcomeCounts).map(([name, value]) => ({ name: name.replaceAll('_', ' '), value }))}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="name" interval={0} tick={{ fontSize: 11 }} />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Bar dataKey="value" fill="#2563eb" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>
                </div>

                <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h2 className="font-semibold text-slate-900">Campaign health</h2>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[650px] text-left text-sm">
                      <thead className="border-b text-xs uppercase text-slate-500">
                        <tr><th className="px-3 py-3">Campaign</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Recipients</th><th className="px-3 py-3">Completed</th><th className="px-3 py-3">Failed</th><th className="px-3 py-3">Success rate</th></tr>
                      </thead>
                      <tbody className="divide-y">
                        {callAnalyticsQuery.data.campaignPerformance.map((campaign) => (
                          <tr key={campaign.id}>
                            <td className="px-3 py-3 font-medium">{campaign.name}</td>
                            <td className="px-3 py-3">{campaign.status}</td>
                            <td className="px-3 py-3">{campaign.recipients}</td>
                            <td className="px-3 py-3">{campaign.completedCalls}</td>
                            <td className="px-3 py-3">{campaign.failedCalls}</td>
                            <td className="px-3 py-3">{campaign.successRate}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
            {callAnalyticsQuery.error && <p role="alert" className="mt-6 text-sm text-red-700">Unable to load call analytics.</p>}

            {paymentAnalyticsQuery.data && (
              <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="font-semibold text-slate-900">Payment operations</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <div><p className="text-sm text-slate-500">Paid commitments</p><p className="mt-1 text-xl font-bold">INR {paymentAnalyticsQuery.data.paidAmount.toLocaleString()}</p></div>
                  <div><p className="text-sm text-slate-500">Pending commitments</p><p className="mt-1 text-xl font-bold">INR {paymentAnalyticsQuery.data.pendingAmountCommitted.toLocaleString()}</p></div>
                  <div><p className="text-sm text-slate-500">Overdue commitments</p><p className="mt-1 text-xl font-bold text-red-700">{paymentAnalyticsQuery.data.overdueCommitments}</p></div>
                  <div><p className="text-sm text-slate-500">Overdue follow-ups</p><p className="mt-1 text-xl font-bold text-red-700">{paymentAnalyticsQuery.data.overdueFollowUps}</p></div>
                </div>
                <div className="mt-6 h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={paymentAnalyticsQuery.data.monthly}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="amount" name="Committed" fill="#2563eb" />
                      <Bar dataKey="paid" name="Paid" fill="#059669" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}
            {paymentAnalyticsQuery.error && <p role="alert" className="mt-6 text-sm text-red-700">Unable to load payment analytics.</p>}
          </>
        )}
      </section>
    </main>
  );
}
