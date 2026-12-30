import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, Check, Clock3, Plus, RefreshCw, Wallet } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { isViewer } from '../lib/user-role';
import { formatDate, formatMoney, formatStatus } from '../lib/formatters';
import InternalLayout from '../components/InternalLayout';
import { Button, DateText, Dialog, EmptyState, Input, Select, Skeleton, StatusBadge, Tabs } from '../components/InternalUi';

interface CustomerList {
  items: Array<{ id: string; customerName: string; mobileNumber: string }>;
  total: number;
}

interface FollowUp {
  id: string;
  dueAt: string;
  note: string | null;
  status: string;
  customer: { id: string; customerName: string; mobileNumber: string };
  call: { id: string; outcomeType: string | null; summary: string | null } | null;
}

interface Commitment {
  id: string;
  amount: string;
  promisedAt: string;
  status: string;
  customer: { id: string; customerName: string; mobileNumber: string };
  call: { id: string; outcomeType: string | null; summary: string | null } | null;
}

type InboxItem =
  | { kind: 'follow-up'; id: string; date: string; status: string; customer: FollowUp['customer']; note: string | null; call: FollowUp['call'] }
  | { kind: 'promise'; id: string; date: string; status: string; customer: Commitment['customer']; amount: string; call: Commitment['call'] };

type PromiseInboxItem = Extract<InboxItem, { kind: 'promise' }>;
type InboxTab = 'today' | 'overdue' | 'upcoming' | 'done';

function indiaDate(value: string | Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(value));
}

function inboxTab(item: InboxItem, today: string): InboxTab {
  if (item.kind === 'follow-up') {
    if (item.status !== 'PENDING') return 'done';
  } else {
    if (['PAID', 'MISSED', 'CANCELLED'].includes(item.status)) return 'done';
  }
  const date = indiaDate(item.date);
  if (date === today) return 'today';
  return date < today ? 'overdue' : 'upcoming';
}

function customerOption(customer: CustomerList['items'][number]) {
  return `${customer.customerName} · ${customer.mobileNumber}`;
}

export default function OperationsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedCustomerId = searchParams.get('customerId') ?? '';
  const requestedCallId = searchParams.get('callId') ?? '';
  const [activeTab, setActiveTab] = useState<InboxTab>('today');
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [commitmentOpen, setCommitmentOpen] = useState(false);
  const [paidDialog, setPaidDialog] = useState<PromiseInboxItem | null>(null);
  const [followUpCustomer, setFollowUpCustomer] = useState(requestedCustomerId);
  const [followUpCallId, setFollowUpCallId] = useState(requestedCallId);
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [commitmentCustomer, setCommitmentCustomer] = useState(requestedCustomerId);
  const [amount, setAmount] = useState('');
  const [promisedDate, setPromisedDate] = useState('');
  const [message, setMessage] = useState('');

  const customersQuery = useQuery({
    queryKey: ['customer-options'],
    queryFn: () => apiRequest<CustomerList>('/customers?page=1&pageSize=100'),
  });
  const followUpsQuery = useQuery({
    queryKey: ['follow-ups'],
    queryFn: () => apiRequest<FollowUp[]>('/follow-ups'),
  });
  const commitmentsQuery = useQuery({
    queryKey: ['payment-commitments'],
    queryFn: () => apiRequest<Commitment[]>('/payment-commitments'),
  });

  useEffect(() => {
    if (requestedCustomerId) {
      setFollowUpCustomer(requestedCustomerId);
      setCommitmentCustomer(requestedCustomerId);
      setFollowUpCallId(requestedCallId);
      setFollowUpOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [requestedCustomerId, requestedCallId, setSearchParams]);

  const items = useMemo<InboxItem[]>(() => [
    ...(followUpsQuery.data ?? []).map((item): InboxItem => ({
      kind: 'follow-up',
      id: item.id,
      date: item.dueAt,
      status: item.status,
      customer: item.customer,
      note: item.note,
      call: item.call,
    })),
    ...(commitmentsQuery.data ?? []).map((item): InboxItem => ({
      kind: 'promise',
      id: item.id,
      date: item.promisedAt,
      status: item.status,
      customer: item.customer,
      amount: item.amount,
      call: item.call,
    })),
  ], [followUpsQuery.data, commitmentsQuery.data]);
  const today = indiaDate(new Date());
  const grouped = useMemo(() => items.reduce<Record<InboxTab, InboxItem[]>>((groups, item) => {
    groups[inboxTab(item, today)].push(item);
    return groups;
  }, { today: [], overdue: [], upcoming: [], done: [] }), [items, today]);
  const visibleItems = useMemo(() => [...grouped[activeTab]].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()), [grouped, activeTab]);

  const refreshOperations = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['follow-ups'] }),
      queryClient.invalidateQueries({ queryKey: ['payment-commitments'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-payment-analytics'] }),
    ]);
  };
  const createFollowUp = useMutation({
    mutationFn: () => apiRequest<FollowUp>('/follow-ups', {
      method: 'POST',
      body: JSON.stringify({
        customerId: followUpCustomer,
        callId: followUpCallId || undefined,
        dueAt: new Date(followUpDate).toISOString(),
        note: followUpNote || undefined,
      }),
    }),
    onSuccess: async () => {
      await refreshOperations();
      setFollowUpOpen(false);
      setFollowUpDate('');
      setFollowUpNote('');
      setMessage('Follow-up scheduled.');
    },
  });
  const updateFollowUp = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest<FollowUp>(`/follow-ups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: refreshOperations,
  });
  const createCommitment = useMutation({
    mutationFn: () => apiRequest<Commitment>('/payment-commitments', {
      method: 'POST',
      body: JSON.stringify({
        customerId: commitmentCustomer,
        amount: Number(amount),
        promisedAt: new Date(`${promisedDate}T00:00:00.000Z`).toISOString(),
      }),
    }),
    onSuccess: async () => {
      await refreshOperations();
      setCommitmentOpen(false);
      setAmount('');
      setPromisedDate('');
      setMessage('Payment promise recorded.');
    },
  });
  const updateCommitment = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest<Commitment>(`/payment-commitments/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: async () => {
      await refreshOperations();
      setPaidDialog(null);
      setMessage('Promise status updated.');
    },
  });

  async function submitFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    try {
      await createFollowUp.mutateAsync();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to schedule follow-up');
    }
  }

  async function submitCommitment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    try {
      await createCommitment.mutateAsync();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to record payment promise');
    }
  }

  const customers = customersQuery.data?.items ?? [];
  const todayFollowUps = (followUpsQuery.data ?? []).filter((item) => item.status === 'PENDING' && indiaDate(item.dueAt) === today).length;
  const canManage = !isViewer();

  return (
    <InternalLayout
      active="operations"
      eyebrow="Operate"
      title="Follow-ups & promises"
      description="One inbox for callbacks and payment commitments."
      actions={canManage ? <>
        <Button variant="secondary" type="button" onClick={() => setFollowUpOpen(true)}><CalendarDays size={15} /> Schedule follow-up</Button>
        <Button type="button" onClick={() => setCommitmentOpen(true)}><Plus size={15} /> Record promise</Button>
      </> : undefined}
    >
      {message && <div className={`pl-toast-message${message.startsWith('Unable') ? ' pl-toast-message--error' : ''}`} role="status">{message}<button type="button" onClick={() => setMessage('')} aria-label="Dismiss message">×</button></div>}
      <div className="pl-inbox-controls">
        <Tabs
          value={activeTab}
          onChange={(value) => setActiveTab(value as InboxTab)}
          tabs={[
            { value: 'today', label: 'Today', count: grouped.today.length },
            { value: 'overdue', label: 'Overdue', count: grouped.overdue.length },
            { value: 'upcoming', label: 'Upcoming', count: grouped.upcoming.length },
            { value: 'done', label: 'Done', count: grouped.done.length },
          ]}
        />
        <div className="pl-view-toggle" role="group" aria-label="Follow-up display">
          <button type="button" className={view === 'list' ? 'is-active' : ''} onClick={() => setView('list')}>List</button>
          <button type="button" className={view === 'calendar' ? 'is-active' : ''} onClick={() => setView('calendar')}>Calendar</button>
        </div>
      </div>

      {(followUpsQuery.isLoading || commitmentsQuery.isLoading) && <div className="pl-list-skeleton" role="status" aria-label="Loading follow-ups">{[1, 2, 3].map((item) => <Skeleton key={item} />)}</div>}
      {(followUpsQuery.error || commitmentsQuery.error) && <div className="pl-error-banner" role="alert"><span>{followUpsQuery.error?.message ?? commitmentsQuery.error?.message}</span><button type="button" onClick={() => { void followUpsQuery.refetch(); void commitmentsQuery.refetch(); }}><RefreshCw size={14} /> Try again</button></div>}
      {customersQuery.error && <div className="pl-error-banner" role="alert"><span>{customersQuery.error.message}</span><button type="button" onClick={() => void customersQuery.refetch()}>Try again</button></div>}
      {!followUpsQuery.isLoading && !commitmentsQuery.isLoading && !followUpsQuery.error && !commitmentsQuery.error && visibleItems.length === 0 && (
        <EmptyState
          title={activeTab === 'today' && todayFollowUps === 0 ? 'Nothing due today' : `No ${activeTab} items`}
          description={activeTab === 'today' ? 'New callbacks and due promises will appear here.' : `Items move into this list when they are ${activeTab}.`}
          action={activeTab !== 'done' ? <Button type="button" onClick={() => setFollowUpOpen(true)}>Schedule a follow-up</Button> : undefined}
        />
      )}
      {!followUpsQuery.isLoading && !commitmentsQuery.isLoading && visibleItems.length > 0 && (
        view === 'list' ? (
          <div className="pl-inbox-list">
            {visibleItems.map((item) => {
              const isBroken = item.kind === 'promise' && item.status === 'MISSED';
              const dueToday = indiaDate(item.date) === today && item.status === 'PENDING';
              const state = item.kind === 'follow-up' ? item.status === 'PENDING' && dueToday ? 'Due today' : formatStatus(item.status) : isBroken ? 'Broken' : dueToday ? 'Due today' : formatStatus(item.status);
              return (
                <article className="pl-inbox-item" key={`${item.kind}-${item.id}`}>
                  <div className={`pl-inbox-item__icon pl-inbox-item__icon--${isBroken ? 'danger' : dueToday ? 'warning' : item.kind === 'promise' && item.status === 'PAID' ? 'success' : 'info'}`} aria-hidden="true">{item.kind === 'follow-up' ? <Clock3 size={16} /> : <Wallet size={16} />}</div>
                  <div className="pl-inbox-item__main"><div><strong>{item.customer.customerName}</strong><StatusBadge value={isBroken ? 'BROKEN' : dueToday ? 'OVERDUE' : item.status}>{state}</StatusBadge></div>
                    <p>{item.kind === 'follow-up' ? item.note ?? 'Customer callback' : `Payment promise · ${formatMoney(item.amount)}`}</p>
                    {item.call?.outcomeType && <small>From call · {formatStatus(item.call.outcomeType)}</small>}
                  </div>
                  <div className="pl-inbox-item__date"><span>{item.kind === 'promise' ? 'Promised' : 'Due'}</span><DateText dateOnly={item.kind === 'promise'} value={item.date} /></div>
                  <div className="pl-inbox-item__actions">
                    {canManage && item.kind === 'follow-up' && item.status === 'PENDING' && <Button variant="secondary" type="button" disabled={updateFollowUp.isPending} onClick={() => void updateFollowUp.mutateAsync({ id: item.id, status: 'COMPLETED' }).catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Unable to complete follow-up'))}><Check size={14} /> Done</Button>}
                    {canManage && item.kind === 'promise' && item.status === 'PENDING' && <Button type="button" onClick={() => setPaidDialog(item)}>Mark paid</Button>}
                    {canManage && item.kind === 'promise' && item.status === 'PENDING' && indiaDate(item.date) < today && <Button variant="secondary" type="button" disabled={updateCommitment.isPending} onClick={() => void updateCommitment.mutateAsync({ id: item.id, status: 'MISSED' }).catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Unable to update promise'))}>Mark broken</Button>}
                  </div>
                </article>
              );
            })}
          </div>
        ) : <InboxCalendar items={visibleItems} today={today} />
      )}

      <Dialog open={followUpOpen} title="Schedule a follow-up" onClose={() => setFollowUpOpen(false)}>
        <form className="pl-dialog-form" onSubmit={(event) => void submitFollowUp(event)}>
          <label>Customer<Select required value={followUpCustomer} onChange={(event) => setFollowUpCustomer(event.target.value)}><option value="">Choose a customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customerOption(customer)}</option>)}</Select></label>
          <label>Date and time<Input required type="datetime-local" value={followUpDate} onChange={(event) => setFollowUpDate(event.target.value)} /></label>
          <label>Note<Input maxLength={1000} value={followUpNote} onChange={(event) => setFollowUpNote(event.target.value)} placeholder="What should the team follow up on?" /></label>
          {createFollowUp.error && <p className="pl-form-error" role="alert">{createFollowUp.error.message}</p>}
          <footer><Button variant="secondary" type="button" onClick={() => setFollowUpOpen(false)}>Cancel</Button><Button type="submit" disabled={createFollowUp.isPending || !customers.length}>{createFollowUp.isPending ? 'Saving…' : 'Schedule follow-up'}</Button></footer>
        </form>
      </Dialog>

      <Dialog open={commitmentOpen} title="Record a payment promise" onClose={() => setCommitmentOpen(false)}>
        <form className="pl-dialog-form" onSubmit={(event) => void submitCommitment(event)}>
          <label>Customer<Select required value={commitmentCustomer} onChange={(event) => setCommitmentCustomer(event.target.value)}><option value="">Choose a customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customerOption(customer)}</option>)}</Select></label>
          <label>Promised amount<Input required type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label>Promised date<Input required type="date" value={promisedDate} onChange={(event) => setPromisedDate(event.target.value)} /></label>
          {createCommitment.error && <p className="pl-form-error" role="alert">{createCommitment.error.message}</p>}
          <footer><Button variant="secondary" type="button" onClick={() => setCommitmentOpen(false)}>Cancel</Button><Button type="submit" disabled={createCommitment.isPending || !customers.length}>{createCommitment.isPending ? 'Saving…' : 'Record promise'}</Button></footer>
        </form>
      </Dialog>

      <Dialog open={Boolean(paidDialog)} title="Mark promise as paid" onClose={() => setPaidDialog(null)}>
        {paidDialog && <div className="pl-dialog-form">
          <p className="pl-paid-confirmation">Confirm that <strong>{paidDialog.customer.customerName}</strong> paid <strong>{formatMoney(paidDialog.amount)}</strong>.</p>
          <label>Payment method<Select disabled value="not-recorded" onChange={() => undefined}><option value="not-recorded">Not recorded by current API</option></Select></label>
          <label>Payment date<Input disabled type="date" value={paidDialog.date.slice(0, 10)} onChange={() => undefined} /></label>
          <p className="pl-api-note">The current API only accepts a status update; payment method and actual payment date cannot be saved yet.</p>
          {updateCommitment.error && <p role="alert" className="pl-form-error">{updateCommitment.error.message}</p>}
          <footer><Button variant="secondary" type="button" onClick={() => setPaidDialog(null)}>Cancel</Button><Button type="button" disabled={updateCommitment.isPending} onClick={() => void updateCommitment.mutateAsync({ id: paidDialog.id, status: 'PAID' }).catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Unable to mark promise paid'))}>{updateCommitment.isPending ? 'Saving…' : 'Confirm paid'}</Button></footer>
        </div>}
      </Dialog>
    </InternalLayout>
  );
}

function InboxCalendar({ items, today }: { items: InboxItem[]; today: string }) {
  const [year, monthNumber] = today.split('-').map(Number);
  const todayDate = new Date(Date.UTC(year, monthNumber - 1, 15, 12));
  const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const weekStartOffset = (monthStart.getUTCDay() + 6) % 7;
  const days = Array.from({ length: weekStartOffset + daysInMonth }, (_, index) => {
    const day = index - weekStartOffset + 1;
    const date = day > 0 ? `${year}-${String(monthNumber).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
    return { day: day > 0 ? day : null, date, items: items.filter((item) => indiaDate(item.date) === date) };
  });

  return (
    <section className="pl-calendar">
      <header><h2>{new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(todayDate)}</h2><span>Items are grouped by their due date</span></header>
      <div className="pl-calendar__grid">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <strong className="pl-calendar__weekday" key={day}>{day}</strong>)}
        {days.map((item, index) => <div className={`pl-calendar__day${item.date === today ? ' is-today' : ''}`} key={`${item.date}-${index}`}>
          {item.day && <span>{item.day}</span>}
          {item.items.slice(0, 2).map((entry) => <small key={`${entry.kind}-${entry.id}`}>{entry.customer.customerName}</small>)}
          {item.items.length > 2 && <em>+{item.items.length - 2} more</em>}
        </div>)}
      </div>
      {items.length === 0 && <EmptyState title="No items in this view" description="Choose another inbox tab to see other dates." />}
    </section>
  );
}
