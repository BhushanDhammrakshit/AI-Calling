import { useConfirmation, campaignConfirmation } from '../components/Confirmation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Pause, Play, RefreshCw, Users } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest } from '../lib/api';
import { formatStatus } from '../lib/formatters';
import { formatCallResult } from '../lib/call-formatters';
import { isViewer } from '../lib/user-role';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, EmptyState, Skeleton, StatusBadge } from '../components/InternalUi';

interface Campaign {
  id: string;
  name: string;
  script: string;
  language: string;
  status: string;
  createdAt: string;
  _count: { calls: number };
}

interface CampaignCall {
  id: string;
  status: string;
  outcomeType: string | null;
  outcome: string | null;
  initiatedAt: string | null;
  customer: { customerName: string; mobileNumber: string };
  campaign: { id: string } | null;
}

export default function CampaignDetailPage() {
  const confirmAction = useConfirmation();
  const { campaignId = '' } = useParams();
  const queryClient = useQueryClient();
  const canManage = !isViewer();
  const campaignsQuery = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => apiRequest<Campaign[]>('/campaigns'),
  });
  const callsQuery = useQuery({
    queryKey: ['calls'],
    queryFn: () => apiRequest<CampaignCall[]>('/calls?limit=100'),
    refetchInterval: 10_000,
  });
  const campaign = campaignsQuery.data?.find((item) => item.id === campaignId);
  const recipientCalls = (callsQuery.data ?? []).filter((call) => call.campaign?.id === campaignId);
  const counts = recipientCalls.reduce<Record<string, number>>((result, call) => {
    result[call.status] = (result[call.status] ?? 0) + 1;
    return result;
  }, {});
  const outcomeCounts = recipientCalls.reduce<Record<string, number>>((result, call) => {
    const outcome = call.outcomeType ?? call.outcome;
    if (outcome) result[formatStatus(outcome)] = (result[formatStatus(outcome)] ?? 0) + 1;
    return result;
  }, {});
  const resolvedCalls = recipientCalls.filter((call) => ['COMPLETED', 'FAILED', 'BUSY', 'NO_ANSWER'].includes(call.status)).length;
  const progress = campaign?._count.calls ? Math.round((resolvedCalls / campaign._count.calls) * 100) : 0;
  const startCampaign = useMutation({
    mutationFn: () => apiRequest<{ queuedCalls: number }>(`/campaigns/${encodeURIComponent(campaignId)}/start`, { method: 'POST' }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['calls'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      ]);
    },
  });

  async function start() {
    if (!campaign || !(await confirmAction(campaignConfirmation(campaign.name, campaign._count.calls)))) return;
    startCampaign.mutate();
  }

  return (
    <InternalLayout
      title={campaign?.name ?? 'Campaign'}
      actions={<Link className="internal-secondary-button pl-back-link" to="/campaigns"><ArrowLeft size={15} /> Campaigns</Link>}
    >
      {(campaignsQuery.isLoading || callsQuery.isLoading) && <div className="pl-detail-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {(campaignsQuery.error || callsQuery.error) && <div role="alert" className="pl-error-banner"><span>{campaignsQuery.error?.message ?? callsQuery.error?.message}</span><button type="button" onClick={() => { void campaignsQuery.refetch(); void callsQuery.refetch(); }}><RefreshCw size={14} /> Try again</button></div>}
      {!campaignsQuery.isLoading && !campaignsQuery.error && !campaign && <EmptyState title="Campaign not found" description="This campaign may no longer be available." action={<Link className="internal-secondary-button" to="/campaigns">Back to campaigns</Link>} />}
      {campaign && (
        <>
          <section className="pl-campaign-detail-hero">
            <div className="pl-campaign-detail-hero__heading"><span><Users size={18} /></span><div><StatusBadge value={campaign.status} /><p>{campaign.language} · Created {new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(campaign.createdAt))}</p></div></div>
            <div className="pl-campaign-detail-hero__actions">
              {campaign.status === 'DRAFT' && canManage && <Button type="button" disabled={startCampaign.isPending} onClick={() => void start()}><Play size={14} /> Start campaign</Button>}
              <Button variant="secondary" type="button" disabled title="Pause and resume are not supported by the current API."><Pause size={14} /> Pause</Button>
            </div>
            {startCampaign.error && <p role="alert" className="pl-form-error">{startCampaign.error.message}</p>}
          </section>

          <div className="pl-kpi-strip pl-campaign-detail-kpis">
            <div className="metric-card"><p>Total recipients</p><strong className="metric-card__value">{campaign._count.calls}</strong></div>
            <div className="metric-card"><p>Call records loaded</p><strong className="metric-card__value">{recipientCalls.length}</strong></div>
            <div className="metric-card"><p>Calls with a result</p><strong className="metric-card__value">{resolvedCalls}</strong></div>
            <div className="metric-card"><p>Observed progress</p><strong className="metric-card__value">{progress}%</strong></div>
          </div>
          <p className="pl-api-note">Campaign progress and recipients are based on the current calls endpoint, which returns the 100 most recent calls. Full campaign status requires a campaign detail API.</p>

          <div className="pl-campaign-detail-grid">
            <Card className="pl-detail-card">
              <header className="pl-detail-card__header"><div><h2>Recipient activity</h2><p>Most recent call records returned by the API</p></div></header>
              {recipientCalls.length ? <div className="pl-campaign-recipients">
                {recipientCalls.map((call) => <article key={call.id}><div><strong>{call.customer.customerName}</strong><small>{call.initiatedAt ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(call.initiatedAt)) : 'Time not recorded'}</small></div><StatusBadge value={call.status}>{formatCallResult(call.status)}</StatusBadge><span>{call.outcomeType || call.outcome ? formatStatus(call.outcomeType ?? call.outcome ?? '') : 'Outcome not captured'}</span></article>)}
              </div> : <EmptyState title="No call activity yet" description="Call results will appear here once this campaign has been started." />}
            </Card>
            <div className="pl-campaign-detail-side">
              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Outcome breakdown</h2><p>From available call records</p></div></header>
                {Object.keys(outcomeCounts).length ? <div className="pl-campaign-outcomes"><ResponsiveContainer width="100%" height={220}>
                  <BarChart data={Object.entries(outcomeCounts).map(([name, value]) => ({ name, value }))} layout="vertical" margin={{ left: 8, right: 10, top: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--internal-border)" />
                    <XAxis type="number" allowDecimals={false} />
                    <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="value" name="Calls" fill="var(--internal-accent)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer></div> : <p className="pl-campaign-detail__empty">Outcome data appears after a call conversation has been classified.</p>}
              </Card>
              <Card className="pl-detail-card">
                <header className="pl-detail-card__header"><div><h2>Call results</h2><p>Available status counts</p></div></header>
                <dl className="pl-extracted-data">{Object.entries(counts).map(([status, count]) => <div key={status}><dt><StatusBadge value={status}>{formatCallResult(status)}</StatusBadge></dt><dd>{count}</dd></div>)}</dl>
              </Card>
              <Card className="pl-detail-card pl-campaign-script"><header className="pl-detail-card__header"><div><h2>Call purpose</h2><p>Approved campaign script</p></div></header><p>{campaign.script}</p></Card>
            </div>
          </div>
        </>
      )}
    </InternalLayout>
  );
}
