import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, CircleAlert, Clock3, PhoneCall, RefreshCw, Wallet } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatMoney, formatStatus } from '../lib/formatters';
import InternalLayout from '../components/InternalLayout';
import { ChartCard, EmptyState, Skeleton, StatCard, StatusBadge } from '../components/InternalUi';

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

interface AttentionCall {
  id: string;
  status: string;
  outcomeType: string | null;
  outcome: string | null;
  customer: { id: string; customerName: string };
  initiatedAt: string | null;
}

interface FollowUp {
  id: string;
  dueAt: string;
  status: string;
  customer: { id: string; customerName: string };
}

interface Commitment {
  id: string;
  promisedAt: string;
  status: string;
  customer: { id: string; customerName: string };
}

function monthLabel(month: string) {
  const date = new Date(`${month}-01T12:00:00`);
  return new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(date);
}

function todayInIndia() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export default function DashboardPage() {
  const summary = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary'),
  });
  const calls = useQuery({
    queryKey: ['dashboard-call-analytics'],
    queryFn: () => apiRequest<CallAnalytics>('/dashboard/call-analytics'),
  });
  const payments = useQuery({
    queryKey: ['dashboard-payment-analytics'],
    queryFn: () => apiRequest<PaymentAnalytics>('/dashboard/payment-analytics'),
  });
  const recentCalls = useQuery({
    queryKey: ['overview-attention-calls'],
    queryFn: () => apiRequest<AttentionCall[]>('/calls?limit=100'),
  });
  const followUps = useQuery({
    queryKey: ['overview-attention-follow-ups'],
    queryFn: () => apiRequest<FollowUp[]>('/follow-ups'),
  });
  const commitments = useQuery({
    queryKey: ['overview-attention-commitments'],
    queryFn: () => apiRequest<Commitment[]>('/payment-commitments'),
  });

  const outcomes = useMemo(() => Object.entries(calls.data?.outcomeCounts ?? {})
    .map(([name, value]) => ({ name: formatStatus(name), value }))
    .sort((a, b) => b.value - a.value), [calls.data?.outcomeCounts]);
  const attention = useMemo(() => {
    const items: Array<{ id: string; name: string; label: string; date?: string; href: string; tone: 'warning' | 'danger' }> = [];
    for (const call of recentCalls.data ?? []) {
      const result = call.status.toUpperCase();
      const outcome = (call.outcomeType ?? call.outcome ?? '').toUpperCase();
      if (['FAILED', 'BUSY', 'NO_ANSWER'].includes(result)) {
        items.push({ id: call.id, name: call.customer.customerName, label: `Call ${formatStatus(result).toLowerCase()}`, date: call.initiatedAt ?? undefined, href: `/calls/${encodeURIComponent(call.id)}`, tone: 'danger' });
      } else if (['REQUIRES_REVIEW', 'NEEDS_REVIEW', 'REVIEW'].includes(outcome)) {
        items.push({ id: call.id, name: call.customer.customerName, label: 'Needs call review', date: call.initiatedAt ?? undefined, href: `/calls/${encodeURIComponent(call.id)}`, tone: 'warning' });
      }
    }
    for (const followUp of followUps.data ?? []) {
      if (followUp.status === 'PENDING' && new Date(followUp.dueAt).getTime() <= Date.now()) {
        items.push({ id: followUp.id, name: followUp.customer.customerName, label: 'Callback due', date: followUp.dueAt, href: '/operations', tone: 'warning' });
      }
    }
    for (const commitment of commitments.data ?? []) {
      if (commitment.status === 'PENDING' && new Date(commitment.promisedAt).getTime() < Date.now()) {
        items.push({ id: commitment.id, name: commitment.customer.customerName, label: 'Payment promise overdue', date: commitment.promisedAt, href: '/operations', tone: 'warning' });
      }
    }
    return items.slice(0, 6);
  }, [recentCalls.data, followUps.data, commitments.data]);

  const callsToday = calls.data?.daily.find((day) => day.date === todayInIndia())?.calls ?? 0;
  const totalCommitments = Object.values(payments.data?.statusCounts ?? {}).reduce((total, count) => total + count, 0);
  const promiseKeptRate = totalCommitments
    ? Math.round(((payments.data?.statusCounts.PAID ?? 0) / totalCommitments) * 100)
    : 0;

  return (
    <InternalLayout
      active="dashboard"
      eyebrow="Your business at a glance"
      title="Overview"
      providerStatus={calls.data?.providerCallHealth.status}
      actions={<button className="internal-secondary-button" type="button">Last 30 days <span aria-hidden="true">⌄</span></button>}
    >
      {summary.error && (
        <div className="pl-error-banner" role="alert">
          <span>{summary.error.message}</span>
          <button type="button" onClick={() => void summary.refetch()}><RefreshCw size={14} /> Try again</button>
        </div>
      )}
      <section className="pl-kpi-strip" aria-label="Key performance indicators">
        <StatCard label="Amount promised" value={payments.data ? formatMoney(payments.data.pendingAmountCommitted) : <Skeleton className="pl-stat-skeleton" />} icon={<Wallet size={16} />} caption="Still pending" />
        <StatCard label="Amount collected" value={payments.data ? formatMoney(payments.data.paidAmount) : <Skeleton className="pl-stat-skeleton" />} tone="success" icon={<Wallet size={16} />} caption="Confirmed payments" />
        <StatCard label="Promise kept rate" value={payments.data ? `${promiseKeptRate}%` : <Skeleton className="pl-stat-skeleton" />} tone="success" caption="Paid commitments" />
        <StatCard label="Answer rate" value={calls.data ? `${calls.data.answerRate}%` : <Skeleton className="pl-stat-skeleton" />} icon={<PhoneCall size={16} />} caption="Last 30 days" />
        <StatCard label="Calls today" value={calls.data ? callsToday : <Skeleton className="pl-stat-skeleton" />} icon={<PhoneCall size={16} />} caption="India time" />
      </section>

      <div className="pl-overview-grid">
        <section className="pl-panel pl-attention">
          <header className="pl-panel__header">
            <div><h2>Needs attention</h2><p>Follow up on what matters today</p></div>
            <Link to="/operations">View inbox <ArrowRight size={14} /></Link>
          </header>
          {recentCalls.isLoading || followUps.isLoading || commitments.isLoading ? (
            <div className="pl-attention__loading"><Skeleton /><Skeleton /><Skeleton /></div>
          ) : recentCalls.error || followUps.error || commitments.error ? (
            <div className="pl-inline-error" role="alert"><span>Couldn’t load attention items.</span><button type="button" onClick={() => { void recentCalls.refetch(); void followUps.refetch(); void commitments.refetch(); }}>Retry</button></div>
          ) : attention.length === 0 ? (
            <EmptyState title="You’re all caught up" description="Any failed calls, due callbacks, or overdue promises will appear here." icon={<CircleAlert size={20} />} />
          ) : (
            <div className="pl-attention__list">
              {attention.map((item) => (
                <article key={`${item.href}-${item.id}`} className="pl-attention__item">
                  <span className={`pl-attention__icon pl-attention__icon--${item.tone}`} aria-hidden="true">{item.tone === 'danger' ? <CircleAlert size={16} /> : <Clock3 size={16} />}</span>
                  <div className="pl-attention__body"><strong>{item.name}</strong><span>{item.label}</span></div>
                  {item.date && <time>{formatDate(item.date)}</time>}
                  <Link to={item.href} aria-label={`Review ${item.name}: ${item.label}`}><ArrowRight size={15} /></Link>
                </article>
              ))}
            </div>
          )}
        </section>

        <ChartCard title="Calls over time · last 30 days" className="pl-overview-chart pl-calls-chart">
          {calls.isLoading ? <div className="pl-chart-loading"><Skeleton /><Skeleton /></div> : calls.error ? <div role="alert" className="pl-inline-error">Unable to load call activity. <button type="button" onClick={() => void calls.refetch()}>Retry</button></div> : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={calls.data?.daily ?? []} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--internal-border)" />
                <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(5)} tick={{ fontSize: 10, fill: 'var(--internal-muted)' }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--internal-muted)' }} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={(value) => formatDate(String(value))} />
                <Legend />
                <Line type="monotone" dataKey="completed" name="Answered" stroke="#168653" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="failed" name="Unsuccessful" stroke="#c1393d" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Conversation outcomes" className="pl-overview-chart pl-outcomes-chart">
          {calls.isLoading ? <div className="pl-chart-loading"><Skeleton /><Skeleton /></div> : calls.error ? <div role="alert" className="pl-inline-error">Unable to load outcomes. <button type="button" onClick={() => void calls.refetch()}>Retry</button></div> : outcomes.length === 0 ? <EmptyState title="No outcomes yet" description="Call outcomes will show here after your first conversations." /> : (
            <ResponsiveContainer width="100%" height={Math.max(220, outcomes.length * 34)}>
              <BarChart data={outcomes} layout="vertical" margin={{ top: 0, right: 14, bottom: 0, left: 7 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--internal-border)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--internal-muted)' }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" width={130} interval={0} tick={{ fontSize: 10, fill: 'var(--internal-muted)' }} tickLine={false} axisLine={false} />
                <Tooltip />
                <Bar dataKey="value" name="Calls" fill="#4a63f0" radius={[0, 4, 4, 0]} barSize={14}>
                  {outcomes.map((outcome) => <Cell key={outcome.name} fill="#4a63f0" />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <section className="pl-panel pl-funnel">
          <header className="pl-panel__header"><div><h2>Collection funnel</h2><p>From outreach to confirmed payment</p></div></header>
          {summary.isLoading || payments.isLoading ? <div className="pl-funnel__loading"><Skeleton /><Skeleton /><Skeleton /><Skeleton /></div> : summary.error || payments.error ? <div className="pl-inline-error" role="alert">Unable to load collection funnel.</div> : (
            <div className="pl-funnel__steps">
              {[
                { label: 'Calls placed', value: summary.data?.totalCalls ?? 0, className: 'pl-funnel__step--blue' },
                { label: 'Conversations', value: summary.data?.successfulCalls ?? 0, className: 'pl-funnel__step--indigo' },
                { label: 'Promises recorded', value: (payments.data?.statusCounts.PENDING ?? 0) + (payments.data?.statusCounts.PAID ?? 0), className: 'pl-funnel__step--amber' },
                { label: 'Payments collected', value: payments.data?.statusCounts.PAID ?? 0, className: 'pl-funnel__step--green' },
              ].map((step) => (
                <div className={`pl-funnel__step ${step.className}`} key={step.label}>
                  <span>{step.label}</span><strong>{step.value.toLocaleString('en-IN')}</strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <ChartCard title="Promised vs collected" className="pl-overview-chart pl-payments-chart">
          {payments.isLoading ? <div className="pl-chart-loading"><Skeleton /><Skeleton /></div> : payments.error ? <div role="alert" className="pl-inline-error">Unable to load payment totals. <button type="button" onClick={() => void payments.refetch()}>Retry</button></div> : (
            <>
              <p className="pl-chart-caption">Monthly totals · last 6 months</p>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={payments.data?.monthly.map((entry) => ({ ...entry, label: monthLabel(entry.month) })) ?? []} margin={{ top: 8, right: 10, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--internal-border)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--internal-muted)' }} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`} tick={{ fontSize: 9, fill: 'var(--internal-muted)' }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value) => formatMoney(Number(value))} />
                  <Legend />
                  <Bar dataKey="amount" name="Promised" fill="#94a3ff" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="paid" name="Collected" fill="#168653" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </>
          )}
        </ChartCard>
      </div>

      <section className="pl-panel pl-campaign-health">
        <header className="pl-panel__header"><div><h2>Campaign performance</h2><p>A quick look at your recent outreach</p></div><Link to="/campaigns">All campaigns <ArrowRight size={14} /></Link></header>
        {calls.isLoading ? <div className="pl-campaign-skeleton"><Skeleton /><Skeleton /><Skeleton /></div> : calls.error ? <div role="alert" className="pl-inline-error">Unable to load campaigns. <button type="button" onClick={() => void calls.refetch()}>Retry</button></div> : calls.data?.campaignPerformance.length ? (
          <div className="pl-table-scroll"><table className="pl-overview-table">
            <thead><tr><th>Campaign</th><th>Status</th><th>Recipients</th><th>Answered</th><th>Unsuccessful</th><th>Answer rate</th></tr></thead>
            <tbody>{calls.data.campaignPerformance.map((campaign) => (
              <tr key={campaign.id}><td><strong>{campaign.name}</strong></td><td><StatusBadge value={campaign.status} /></td><td>{campaign.recipients}</td><td>{campaign.completedCalls}</td><td>{campaign.failedCalls}</td><td>{campaign.successRate}%</td></tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No campaigns yet" description="Create a campaign to start reaching customers." action={<Link className="internal-primary-button" to="/campaigns">Create campaign</Link>} />}
      </section>
    </InternalLayout>
  );
}
