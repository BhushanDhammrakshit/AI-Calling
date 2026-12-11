import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';

interface CustomerList {
  items: Array<{ id: string; customerName: string; mobileNumber: string }>;
}

interface FollowUp {
  id: string;
  dueAt: string;
  note: string | null;
  status: string;
  customer: { customerName: string; mobileNumber: string };
  call: { id: string; outcomeType: string | null; summary: string | null } | null;
}

interface Commitment {
  id: string;
  amount: string;
  promisedAt: string;
  status: string;
  customer: { customerName: string; mobileNumber: string };
  call: { id: string; outcomeType: string | null; summary: string | null } | null;
}

export default function OperationsPage() {
  const queryClient = useQueryClient();
  const [followUpCustomer, setFollowUpCustomer] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [commitmentCustomer, setCommitmentCustomer] = useState('');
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

  async function refreshOperations() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['follow-ups'] }),
      queryClient.invalidateQueries({ queryKey: ['payment-commitments'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
    ]);
  }

  const createFollowUp = useMutation({
    mutationFn: () => apiRequest<FollowUp>('/follow-ups', {
      method: 'POST',
      body: JSON.stringify({
        customerId: followUpCustomer,
        dueAt: new Date(followUpDate).toISOString(),
        note: followUpNote || undefined,
      }),
    }),
    onSuccess: async () => {
      await refreshOperations();
      setFollowUpDate('');
      setFollowUpNote('');
      setMessage('Follow-up scheduled.');
    },
  });

  const updateFollowUp = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest<FollowUp>(`/follow-ups/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: refreshOperations,
  });

  const createCommitment = useMutation({
    mutationFn: () => apiRequest<Commitment>('/payment-commitments', {
      method: 'POST',
      body: JSON.stringify({
        customerId: commitmentCustomer,
        amount: Number(amount),
        promisedAt: new Date(promisedDate).toISOString(),
      }),
    }),
    onSuccess: async () => {
      await refreshOperations();
      setAmount('');
      setPromisedDate('');
      setMessage('Payment commitment recorded.');
    },
  });

  const updateCommitment = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest<Commitment>(`/payment-commitments/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: refreshOperations,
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
      setMessage(caught instanceof Error ? caught.message : 'Unable to save commitment');
    }
  }

  const customers = customersQuery.data?.items ?? [];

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
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/calls">Call history</Link>
          <Link className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white" to="/operations">Follow-ups & payments</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/ai-test">Test AI</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/team">Team</Link>
        </nav>
      </aside>
      <section className="flex-1 p-4 md:p-8">
        <header><p className="text-sm text-slate-500">Workspace</p><h1 className="text-2xl font-bold text-slate-900">Follow-ups & payment commitments</h1></header>
        {message && <p role="status" className={`mt-4 text-sm ${message.includes('scheduled') || message.includes('recorded') ? 'text-emerald-700' : 'text-red-700'}`}>{message}</p>}
        {customersQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{customersQuery.error.message}</p>}

        <div className="mt-6 grid gap-6 xl:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">Schedule a follow-up</h2>
            <form onSubmit={submitFollowUp} className="mt-4 grid gap-3">
              <label className="text-sm font-medium text-slate-700">Customer
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" required value={followUpCustomer} onChange={(event) => setFollowUpCustomer(event.target.value)}>
                  <option value="">Select a customer</option>
                  {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.customerName} · {customer.mobileNumber}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Date and time
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="datetime-local" required value={followUpDate} onChange={(event) => setFollowUpDate(event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Note
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={1000} value={followUpNote} onChange={(event) => setFollowUpNote(event.target.value)} />
              </label>
              <button className="justify-self-start rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={createFollowUp.isPending || !customers.length}>
                {createFollowUp.isPending ? 'Saving...' : 'Schedule follow-up'}
              </button>
            </form>
            {followUpsQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{followUpsQuery.error.message}</p>}
            <div className="mt-5 divide-y divide-slate-100">
              {(followUpsQuery.data ?? []).map((followUp) => (
                <article key={followUp.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium text-slate-900">{followUp.customer.customerName} · {followUp.status}</p>
                    <p className="text-sm text-slate-500">{new Date(followUp.dueAt).toLocaleString()} {followUp.note ? `· ${followUp.note}` : ''}</p>
                    {followUp.call && <p className="mt-1 text-xs text-brand-700">Created from call outcome: {followUp.call.outcomeType?.replaceAll('_', ' ') ?? 'Other'}</p>}
                  </div>
                  {followUp.status === 'PENDING' && <button className="text-sm font-medium text-brand-700 hover:underline" type="button" onClick={() => updateFollowUp.mutate({ id: followUp.id, status: 'COMPLETED' })}>Mark complete</button>}
                </article>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">Record a payment commitment</h2>
            <form onSubmit={submitCommitment} className="mt-4 grid gap-3">
              <label className="text-sm font-medium text-slate-700">Customer
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" required value={commitmentCustomer} onChange={(event) => setCommitmentCustomer(event.target.value)}>
                  <option value="">Select a customer</option>
                  {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.customerName} · {customer.mobileNumber}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Amount (INR)
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min="0.01" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Promised date and time
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="datetime-local" required value={promisedDate} onChange={(event) => setPromisedDate(event.target.value)} />
              </label>
              <button className="justify-self-start rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={createCommitment.isPending || !customers.length}>
                {createCommitment.isPending ? 'Saving...' : 'Record commitment'}
              </button>
            </form>
            {commitmentsQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{commitmentsQuery.error.message}</p>}
            <div className="mt-5 divide-y divide-slate-100">
              {(commitmentsQuery.data ?? []).map((commitment) => (
                <article key={commitment.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium text-slate-900">{commitment.customer.customerName} · INR {commitment.amount} · {commitment.status}</p>
                    <p className="text-sm text-slate-500">Promised {new Date(commitment.promisedAt).toLocaleString()}</p>
                    {commitment.call && <p className="mt-1 text-xs text-brand-700">Created from call outcome: {commitment.call.outcomeType?.replaceAll('_', ' ') ?? 'Other'}</p>}
                  </div>
                  {commitment.status === 'PENDING' && <button className="text-sm font-medium text-brand-700 hover:underline" type="button" onClick={() => updateCommitment.mutate({ id: commitment.id, status: 'PAID' })}>Mark paid</button>}
                </article>
              ))}
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}
