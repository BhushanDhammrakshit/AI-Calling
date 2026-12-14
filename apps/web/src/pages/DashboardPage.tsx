import { useQuery } from '@tanstack/react-query';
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
import InternalLayout from '../components/InternalLayout';
import { ChartCard, StatCard } from '../components/InternalUi';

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
    <InternalLayout
      active="dashboard"
      eyebrow="Overview"
      title="Dashboard"
      actions={<button className="internal-secondary-button" type="button">Last 30 days</button>}
    >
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
                <StatCard key={String(label)} label={String(label)} value={value} />
              ))}
            </div>
            {callAnalyticsQuery.data && (
              <>
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                  <StatCard label="Answer rate" value={`${callAnalyticsQuery.data.answerRate}%`} />
                  <StatCard label="Average duration" value={`${callAnalyticsQuery.data.averageDurationSeconds}s`} />
                  <StatCard
                    label="Provider call health"
                    value={callAnalyticsQuery.data.providerCallHealth.status}
                    tone={callAnalyticsQuery.data.providerCallHealth.status === 'HEALTHY' ? 'success' : callAnalyticsQuery.data.providerCallHealth.status === 'DEGRADED' ? 'warning' : 'danger'}
                    caption={`${callAnalyticsQuery.data.providerCallHealth.failureRate}% failure rate`}
                  />
                </div>

                <div className="mt-6 grid gap-6 xl:grid-cols-2">
                  <ChartCard title="Call activity · last 30 days">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={callAnalyticsQuery.data.daily}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(5)} />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Line type="monotone" dataKey="calls" stroke="#4a63f0" strokeWidth={2} />
                          <Line type="monotone" dataKey="completed" stroke="#059669" strokeWidth={2} />
                          <Line type="monotone" dataKey="failed" stroke="#dc2626" strokeWidth={2} />
                        </LineChart>
                      </ResponsiveContainer>
                  </ChartCard>

                  <ChartCard title="Call outcomes">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={Object.entries(callAnalyticsQuery.data.outcomeCounts).map(([name, value]) => ({ name: name.replaceAll('_', ' '), value }))}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="name" interval={0} tick={{ fontSize: 11 }} />
                          <YAxis allowDecimals={false} />
                          <Tooltip />
                          <Bar dataKey="value" fill="#4a63f0" />
                        </BarChart>
                      </ResponsiveContainer>
                  </ChartCard>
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
                      <Bar dataKey="amount" name="Committed" fill="#4a63f0" />
                      <Bar dataKey="paid" name="Paid" fill="#059669" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}
            {paymentAnalyticsQuery.error && <p role="alert" className="mt-6 text-sm text-red-700">Unable to load payment analytics.</p>}
          </>
        )}
    </InternalLayout>
  );
}
