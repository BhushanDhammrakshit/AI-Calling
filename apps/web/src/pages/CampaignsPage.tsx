import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';

interface EligibleCustomer {
  id: string;
  customerName: string;
  mobileNumber: string;
  consentStatus: string | null;
  consentRecordedAt: string | null;
  optedOutAt: string | null;
}

interface CustomerPage {
  items: EligibleCustomer[];
  total: number;
}

interface Campaign {
  id: string;
  name: string;
  status: string;
  language: string;
  _count: { calls: number };
}

const languages = ['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'];

async function loadCustomers(): Promise<EligibleCustomer[]> {
  const firstPage = await apiRequest<CustomerPage>('/customers?page=1&pageSize=100');
  const pageCount = Math.min(Math.ceil(firstPage.total / 100), 5);
  const otherPages = await Promise.all(
    Array.from({ length: Math.max(pageCount - 1, 0) }, (_, index) =>
      apiRequest<CustomerPage>(`/customers?page=${index + 2}&pageSize=100`),
    ),
  );
  return [firstPage, ...otherPages].flatMap((page) => page.items);
}

export default function CampaignsPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [script, setScript] = useState('');
  const [language, setLanguage] = useState('Hindi');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');

  const campaignsQuery = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => apiRequest<Campaign[]>('/campaigns'),
  });
  const customersQuery = useQuery({
    queryKey: ['campaign-eligible-customers'],
    queryFn: loadCustomers,
  });

  const createCampaign = useMutation({
    mutationFn: () =>
      apiRequest<{ id: string }>('/campaigns', {
        method: 'POST',
        body: JSON.stringify({ name, script, language, customerIds: selectedIds }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      setName('');
      setScript('');
      setSelectedIds([]);
      setMessage('Draft campaign created.');
    },
  });

  const startCampaign = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ queuedCalls: number }>(`/campaigns/${id}/start`, { method: 'POST' }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      setMessage(`${result.queuedCalls} calls queued. Check call history for status.`);
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    try {
      await createCampaign.mutateAsync();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to create campaign');
    }
  }

  async function start(id: string) {
    if (!window.confirm('Start this campaign now? This will place real calls to opted-in customers.')) return;
    setMessage('');
    try {
      await startCampaign.mutateAsync(id);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to start campaign');
    }
  }

  const eligibleCustomers = (customersQuery.data ?? []).filter(
    (customer) => customer.consentStatus === 'CONSENTED' && customer.consentRecordedAt && !customer.optedOutAt,
  );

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
          <Link className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white" to="/campaigns">Campaigns</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/calls">Call history</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/operations">Follow-ups & payments</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/ai-test">Test AI</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/team">Team</Link>
        </nav>
      </aside>
      <section className="flex-1 p-4 md:p-8">
        <header><p className="text-sm text-slate-500">Workspace</p><h1 className="text-2xl font-bold text-slate-900">Campaigns</h1></header>
        {message && <p role="status" className={`mt-4 text-sm ${message.includes('queued') || message.includes('created') ? 'text-emerald-700' : 'text-red-700'}`}>{message}</p>}
        <form onSubmit={submit} className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Create a draft</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Campaign name
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="text-sm font-medium text-slate-700">Language
              <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" value={language} onChange={(event) => setLanguage(event.target.value)}>
                {languages.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700 md:col-span-2">Call purpose
              <textarea className="mt-1 min-h-24 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={2500} required value={script} onChange={(event) => setScript(event.target.value)} placeholder="Describe the approved, non-sensitive purpose of the call." />
            </label>
          </div>
          <div className="mt-5">
            <h3 className="text-sm font-semibold text-slate-900">Recipients with recorded call consent</h3>
            {customersQuery.isLoading && <p className="mt-2 text-sm text-slate-500">Loading customers...</p>}
            {customersQuery.error && <p role="alert" className="mt-2 text-sm text-red-700">{customersQuery.error.message}</p>}
            {!customersQuery.isLoading && eligibleCustomers.length === 0 && <p className="mt-2 text-sm text-slate-500">No eligible customers. Record consent and its source on a customer first.</p>}
            <div className="mt-2 grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
              {eligibleCustomers.map((customer) => (
                <label key={customer.id} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(customer.id)}
                    onChange={(event) => setSelectedIds((ids) => event.target.checked ? [...ids, customer.id] : ids.filter((id) => id !== customer.id))}
                  />
                  <span><span className="font-medium">{customer.customerName}</span><span className="ml-2 text-slate-500">{customer.mobileNumber}</span></span>
                </label>
              ))}
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-500">Calls are manually started, limited to weekdays 9 AM–6 PM India time, and are not recorded by default. Verify consent and applicable calling rules before sending.</p>
          <button className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={createCampaign.isPending || selectedIds.length === 0}>
            {createCampaign.isPending ? 'Saving...' : `Save draft (${selectedIds.length} selected)`}
          </button>
        </form>

        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Campaign history</h2>
          {campaignsQuery.isLoading && <p className="mt-4 text-sm text-slate-500">Loading campaigns...</p>}
          {campaignsQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{campaignsQuery.error.message}</p>}
          {(campaignsQuery.data ?? []).length === 0 && !campaignsQuery.isLoading && <p className="mt-4 text-sm text-slate-500">No campaigns yet.</p>}
          <div className="mt-4 divide-y divide-slate-100">
            {(campaignsQuery.data ?? []).map((campaign) => (
              <article key={campaign.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div><p className="font-medium text-slate-900">{campaign.name}</p><p className="text-sm text-slate-500">{campaign.language} · {campaign._count.calls} recipients · {campaign.status}</p></div>
                {campaign.status === 'DRAFT' && (
                  <button className="rounded-lg border border-brand-600 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50" type="button" onClick={() => void start(campaign.id)} disabled={startCampaign.isPending}>Start calls</button>
                )}
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
