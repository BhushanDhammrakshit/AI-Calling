import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import InternalLayout from '../components/InternalLayout';
import { StatusPill, statusTone } from '../components/InternalUi';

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
    <InternalLayout active="operations" eyebrow="Payments" title="Follow-ups & payments">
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
              <button className="internal-primary-button justify-self-start disabled:opacity-60" type="submit" disabled={createFollowUp.isPending || !customers.length}>
                {createFollowUp.isPending ? 'Saving...' : 'Schedule follow-up'}
              </button>
            </form>
            {followUpsQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{followUpsQuery.error.message}</p>}
            <div className="mt-5 divide-y divide-slate-100">
              {(followUpsQuery.data ?? []).map((followUp) => (
                <article key={followUp.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium text-slate-900">{followUp.customer.customerName}</p>
                    <div className="mt-2"><StatusPill tone={statusTone(followUp.status)}>{followUp.status}</StatusPill></div>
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
              <button className="internal-primary-button justify-self-start disabled:opacity-60" type="submit" disabled={createCommitment.isPending || !customers.length}>
                {createCommitment.isPending ? 'Saving...' : 'Record commitment'}
              </button>
            </form>
            {commitmentsQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{commitmentsQuery.error.message}</p>}
            <div className="mt-5 divide-y divide-slate-100">
              {(commitmentsQuery.data ?? []).map((commitment) => (
                <article key={commitment.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium text-slate-900">{commitment.customer.customerName} · INR {commitment.amount}</p>
                    <div className="mt-2"><StatusPill tone={statusTone(commitment.status)}>{commitment.status}</StatusPill></div>
                    <p className="text-sm text-slate-500">Promised {new Date(commitment.promisedAt).toLocaleString()}</p>
                    {commitment.call && <p className="mt-1 text-xs text-brand-700">Created from call outcome: {commitment.call.outcomeType?.replaceAll('_', ' ') ?? 'Other'}</p>}
                  </div>
                  {commitment.status === 'PENDING' && <button className="text-sm font-medium text-brand-700 hover:underline" type="button" onClick={() => updateCommitment.mutate({ id: commitment.id, status: 'PAID' })}>Mark paid</button>}
                </article>
              ))}
            </div>
          </section>
        </div>
    </InternalLayout>
  );
}
