import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileBarChart } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, EmptyState, Skeleton, StatusBadge, StatCard } from '../components/InternalUi';
import { apiRequest } from '../lib/api';
import { formatMoney, formatPhone, formatStatus } from '../lib/formatters';
import { isViewer } from '../lib/user-role';

interface CallAnalytics {
  periodStart: string;
  periodEnd: string;
  daily: Array<{ date: string; calls: number; completed: number; failed: number }>;
  statusCounts: Record<string, number>;
  outcomeCounts: Record<string, number>;
  successRate: number;
  answerRate: number;
  averageDurationSeconds: number;
  providerCallHealth: { status: string; failureRate: number; failedCalls: number; totalCalls: number };
  campaignPerformance: Array<{ id: string; name: string; status: string; recipients: number; completedCalls: number; failedCalls: number; successRate: number }>;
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

interface CallExportRow {
  id: string;
  status: string;
  outcomeType: string | null;
  outcome: string | null;
  initiatedAt: string | null;
  durationSeconds: number | null;
  customer: { customerName: string; mobileNumber: string };
  campaign: { name: string } | null;
}

function exportCalls(rows: CallExportRow[], maskPhones: boolean) {
  const fields = ['Call ID', 'Customer', 'Phone', 'Campaign', 'Call result', 'Conversation outcome', 'Started at', 'Duration seconds'];
  const escape = (value: unknown) => {
    const text = String(value ?? '');
    const spreadsheetSafe = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${spreadsheetSafe.replace(/"/g, '""')}"`;
  };
  const csv = [fields, ...rows.map((call) => [
    call.id,
    call.customer.customerName,
    formatPhone(call.customer.mobileNumber, maskPhones),
    call.campaign?.name ?? 'Quick call',
    formatStatus(call.status),
    formatStatus(call.outcomeType ?? call.outcome ?? ''),
    call.initiatedAt ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(call.initiatedAt)) : '',
    call.durationSeconds ?? '',
  ])].map((row) => row.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'promiseline-calls.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const restricted = isViewer();
  const callsQuery = useQuery({
    queryKey: ['reports-call-analytics'],
    queryFn: () => apiRequest<CallAnalytics>('/dashboard/call-analytics'),
  });
  const paymentsQuery = useQuery({
    queryKey: ['reports-payment-analytics'],
    queryFn: () => apiRequest<PaymentAnalytics>('/dashboard/payment-analytics'),
  });
  const rowsQuery = useQuery({
    queryKey: ['reports-call-rows'],
    queryFn: () => apiRequest<CallExportRow[]>('/calls?limit=100'),
  });
  const outcomeRows = useMemo(() => Object.entries(callsQuery.data?.outcomeCounts ?? {})
    .map(([name, value]) => ({ name: formatStatus(name), value }))
    .sort((left, right) => right.value - left.value), [callsQuery.data?.outcomeCounts]);
  const loading = callsQuery.isLoading || paymentsQuery.isLoading;
  const error = callsQuery.error ?? paymentsQuery.error;

  return (
    <InternalLayout active="reports" eyebrow="Manage" title="Reports" description="Review recovery performance, call outcomes, and campaign activity.">
      <div className="pl-api-callout"><FileBarChart size={17} /><p><strong>Data range follows the existing analytics endpoints.</strong> Call charts cover the latest 30 days and payment totals cover six months. Call costs, arbitrary date ranges, and PDF/XLSX exports are not available.</p></div>
      {loading && <div className="pl-settings-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {error && <div className="pl-error-banner" role="alert"><span>{error.message}</span><button type="button" onClick={() => { void callsQuery.refetch(); void paymentsQuery.refetch(); }}>Try again</button></div>}
      {callsQuery.data && paymentsQuery.data && <>
        <div className="pl-kpi-strip pl-report-kpis">
          <StatCard label="Amount collected" value={formatMoney(paymentsQuery.data.paidAmount)} tone="success" />
          <StatCard label="Promised amount" value={formatMoney(paymentsQuery.data.pendingAmountCommitted)} tone="warning" />
          <StatCard label="Promise kept rate" value={paymentsQuery.data.paidAmount + paymentsQuery.data.pendingAmountCommitted > 0 ? `${Math.round(paymentsQuery.data.paidAmount / (paymentsQuery.data.paidAmount + paymentsQuery.data.pendingAmountCommitted) * 100)}%` : '—'} />
          <StatCard label="Answer rate" value={`${callsQuery.data.answerRate}%`} />
        </div>
        <div className="pl-report-chart-grid">
          <Card className="pl-report-card"><header className="pl-detail-card__header"><div><h2>Call activity</h2><p>Daily calls over the latest 30-day period</p></div></header>
            {callsQuery.data.daily.some((day) => day.calls > 0) ? <div className="pl-report-chart"><ResponsiveContainer width="100%" height={260}><LineChart data={callsQuery.data.daily} margin={{ left: 0, right: 14, top: 8, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--internal-border)" /><XAxis dataKey="date" tickFormatter={(date) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))} minTickGap={24} tick={{ fontSize: 9 }} /><YAxis allowDecimals={false} tick={{ fontSize: 9 }} /><Tooltip /><Legend /><Line type="monotone" dataKey="completed" name="Completed" stroke="#168653" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="failed" name="No answer / failed" stroke="#c1393d" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div> : <EmptyState title="No calls in this period" description="Call analytics will appear after a campaign has placed calls." />}
          </Card>
          <Card className="pl-report-card"><header className="pl-detail-card__header"><div><h2>Conversation outcomes</h2><p>Sorted by count · latest 30 days</p></div></header>
            {outcomeRows.length ? <div className="pl-report-chart"><ResponsiveContainer width="100%" height={Math.max(220, outcomeRows.length * 38)}><BarChart data={outcomeRows} layout="vertical" margin={{ left: 8, right: 12, top: 5, bottom: 5 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--internal-border)" /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 9 }} /><YAxis type="category" dataKey="name" width={112} tick={{ fontSize: 9 }} /><Tooltip /><Bar dataKey="value" name="Calls" fill="#4a63f0" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No outcomes yet" description="Classified conversation outcomes appear here after completed calls." />}
          </Card>
          <Card className="pl-report-card pl-report-campaigns"><header className="pl-detail-card__header"><div><h2>Campaign results</h2><p>Recent campaigns from the analytics service</p></div></header>
            {callsQuery.data.campaignPerformance.length ? <div className="pl-report-campaign-table"><table><thead><tr><th>Campaign</th><th>Status</th><th>Recipients</th><th>Completed</th><th>Success</th></tr></thead><tbody>{callsQuery.data.campaignPerformance.map((campaign) => <tr key={campaign.id}><td>{campaign.name}</td><td><StatusBadge value={campaign.status} /></td><td>{campaign.recipients}</td><td>{campaign.completedCalls}</td><td>{campaign.successRate}%</td></tr>)}</tbody></table></div> : <EmptyState title="No campaigns to report" description="Campaign results will be shown here once outreach begins." />}
          </Card>
        </div>
        <Card className="pl-report-export"><div><strong>Call records export</strong><p>Exports the 100 most recent calls available to your account{restricted ? ' · phone numbers masked for your role' : ''}.</p></div><Button type="button" variant="secondary" disabled={!rowsQuery.data?.length} onClick={() => rowsQuery.data && exportCalls(rowsQuery.data, restricted)}><Download size={14} /> Export current calls CSV</Button></Card>
        {rowsQuery.error && <div className="pl-error-banner" role="alert"><span>{rowsQuery.error.message}</span><button type="button" onClick={() => void rowsQuery.refetch()}>Retry export data</button></div>}
      </>}
    </InternalLayout>
  );
}
