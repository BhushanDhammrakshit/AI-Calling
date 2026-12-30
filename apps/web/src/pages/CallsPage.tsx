import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Filter, Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { formatDateTime, formatStatus } from '../lib/formatters';
import { formatCallDuration, formatCallResult } from '../lib/call-formatters';
import { isViewer } from '../lib/user-role';
import InternalLayout from '../components/InternalLayout';
import { DataTable, DataTableColumn, EmptyState, Input, PhoneText, Select, Skeleton, StatusBadge } from '../components/InternalUi';

export interface CallRecord {
  id: string;
  status: string;
  outcome: string | null;
  outcomeType: string | null;
  outcomeAt: string | null;
  conversationStage?: string;
  promisedPaymentDate?: string | null;
  paymentReason?: string | null;
  paymentClaimedPaid?: boolean;
  requiresFollowup?: boolean;
  followUpReason?: string | null;
  summary: string | null;
  transcript: string | null;
  initiatedAt: string | null;
  startedAt?: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  createdAt?: string;
  customer: { id: string; customerName: string; mobileNumber: string };
  campaign: { id: string; name: string } | null;
  commitments?: Array<{ id: string; amount: string; promisedAt: string; status: string }>;
  followUps?: Array<{ id: string; dueAt: string; note: string | null; status: string }>;
}

export default function CallsPage() {
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [campaignFilter, setCampaignFilter] = useState('all');
  const [savedView, setSavedView] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const query = useQuery({
    queryKey: ['calls'],
    queryFn: () => apiRequest<CallRecord[]>('/calls?limit=100'),
    refetchInterval: 10_000,
  });
  const restricted = isViewer();

  const campaigns = useMemo(
    () => Array.from(new Set((query.data ?? []).map((call) => call.campaign?.name).filter((name): name is string => Boolean(name)))),
    [query.data],
  );
  const filteredCalls = useMemo(() => (query.data ?? []).filter((call) => {
    const result = call.status.toUpperCase();
    const outcome = (call.outcomeType ?? call.outcome ?? '').toUpperCase();
    const quickCall = call.campaign?.name.toLowerCase().startsWith('direct call');
    const callDate = call.initiatedAt ?? call.createdAt;
    const localDate = callDate ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(callDate)) : '';
    const matchesSavedView = savedView === 'all'
      || (savedView === 'quick' && quickCall)
      || (savedView === 'review' && ['NEEDS_REVIEW', 'REQUIRES_REVIEW', 'REVIEW'].includes(outcome))
      || (savedView === 'unsuccessful' && ['FAILED', 'BUSY', 'NO_ANSWER'].includes(result));
    return matchesSavedView
      && (resultFilter === 'all' || result === resultFilter)
      && (outcomeFilter === 'all' || outcome === outcomeFilter)
      && (campaignFilter === 'all' || call.campaign?.name === campaignFilter)
      && (!startDate || (localDate && localDate >= startDate))
      && (!endDate || (localDate && localDate <= endDate))
      && `${call.customer.customerName} ${call.customer.mobileNumber} ${call.campaign?.name ?? ''}`.toLowerCase().includes(search.toLowerCase());
  }), [query.data, savedView, resultFilter, outcomeFilter, campaignFilter, startDate, endDate, search]);
  const outcomes = useMemo(
    () => Array.from(new Set((query.data ?? []).map((call) => call.outcomeType ?? call.outcome).filter((value): value is string => Boolean(value)))),
    [query.data],
  );

  const columns: DataTableColumn<CallRecord>[] = [
    {
      id: 'customer',
      header: 'Customer',
      sortValue: (call) => call.customer.customerName,
      searchable: (call) => `${call.customer.customerName} ${call.customer.mobileNumber}`,
      cell: (call) => <Link className="pl-call-customer" to={`/calls/${encodeURIComponent(call.id)}`}><strong>{call.customer.customerName}</strong><small><PhoneText value={call.customer.mobileNumber} masked={restricted} /></small></Link>,
    },
    {
      id: 'campaign',
      header: 'Campaign',
      sortValue: (call) => call.campaign?.name ?? '',
      searchable: (call) => call.campaign?.name ?? 'Quick call',
      cell: (call) => call.campaign?.name?.toLowerCase().startsWith('direct call')
        ? <span className="pl-quick-call-tag">Quick call</span>
        : <span>{call.campaign?.name ?? 'Quick call'}</span>,
    },
    { id: 'result', header: 'Call result', sortValue: (call) => call.status, cell: (call) => <StatusBadge value={call.status}>{formatCallResult(call.status)}</StatusBadge> },
    {
      id: 'outcome',
      header: 'Conversation outcome',
      sortValue: (call) => call.outcomeType ?? call.outcome ?? '',
      searchable: (call) => call.outcomeType ?? call.outcome ?? 'Not captured',
      cell: (call) => call.outcomeType || call.outcome ? <StatusBadge value={call.outcomeType ?? call.outcome ?? undefined} /> : <span className="pl-muted-text">Not captured</span>,
    },
    { id: 'started', header: 'Started', sortValue: (call) => call.initiatedAt ?? call.createdAt ?? '', cell: (call) => <span className="pl-nowrap">{formatDateTime(call.initiatedAt ?? call.createdAt)}</span> },
    { id: 'duration', header: 'Duration', sortValue: (call) => call.durationSeconds ?? 0, cell: (call) => <span className="pl-nowrap">{formatCallDuration(call)}</span> },
  ];

  return (
    <InternalLayout active="calls" eyebrow="Operate" title="Calls" description="Review call results, conversation outcomes, and follow-up needs.">
      <div className="pl-list-toolbar">
        <div className="pl-saved-views" role="group" aria-label="Saved call views">
          {[
            ['all', 'All calls'],
            ['review', 'Needs review'],
            ['unsuccessful', 'Unsuccessful'],
            ['quick', 'Quick calls'],
          ].map(([value, label]) => <button key={value} type="button" className={savedView === value ? 'is-selected' : ''} onClick={() => setSavedView(value)}>{label}</button>)}
        </div>
        <div className="pl-filter-row">
          <label className="pl-search-field"><Search size={15} /><Input aria-label="Search calls" placeholder="Search customer or campaign" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <Select aria-label="Filter call result" value={resultFilter} onChange={(event) => setResultFilter(event.target.value)}>
            <option value="all">All results</option>{['COMPLETED', 'NO_ANSWER', 'FAILED', 'BUSY', 'IN_PROGRESS'].map((status) => <option key={status} value={status}>{formatCallResult(status)}</option>)}
          </Select>
          <Select aria-label="Filter conversation outcome" value={outcomeFilter} onChange={(event) => setOutcomeFilter(event.target.value)}>
            <option value="all">All outcomes</option>{outcomes.map((outcome) => <option key={outcome} value={outcome}>{formatStatus(outcome)}</option>)}
          </Select>
          <Select aria-label="Filter campaign" value={campaignFilter} onChange={(event) => setCampaignFilter(event.target.value)}>
            <option value="all">All campaigns</option>{campaigns.map((campaign) => <option key={campaign} value={campaign}>{campaign}</option>)}
          </Select>
          <Input type="date" aria-label="Calls from date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          <Input type="date" aria-label="Calls to date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          <span className="pl-filter-count"><Filter size={14} /> {filteredCalls.length} calls</span>
        </div>
      </div>
      {query.isLoading && <div className="pl-list-skeleton" role="status" aria-label="Loading calls">{[1, 2, 3, 4].map((item) => <Skeleton key={item} />)}</div>}
      {query.error && <div className="pl-error-banner" role="alert"><span>{query.error.message}</span><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
      {query.data?.length === 0 && <EmptyState title="No calls yet" description="Calls will show here after starting a campaign." />}
      {query.data && query.data.length > 0 && (
        <DataTable
          rows={filteredCalls}
          columns={columns}
          rowKey={(call) => call.id}
          showSearch={false}
          empty={<EmptyState title="No matching calls" description="Try clearing a filter or changing your search." />}
        />
      )}
      <p className="pl-api-note"><Filter size={13} /> Showing up to 100 recent calls. Advanced filtering and pagination will be server-side when the calls API supports it.</p>
    </InternalLayout>
  );
}
