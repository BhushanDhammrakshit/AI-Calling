import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { CustomerImportRow, parseCustomerCsv } from '../lib/customer-import';

type PaymentStatus =
  | 'PENDING'
  | 'PROMISE_TO_PAY'
  | 'PAID'
  | 'AWAITING_VERIFICATION'
  | 'DISPUTED'
  | 'REFUSED';

interface Customer {
  id: string;
  customerName: string;
  mobileNumber: string;
  email: string | null;
  preferredLanguage: string | null;
  contractNumber: string | null;
  contractAmount: string | null;
  pendingAmount: string | null;
  dueDate: string | null;
  paymentStatus: PaymentStatus;
  consentStatus: string | null;
  consentSource: string | null;
  customerNotes: string | null;
  createdAt: string;
}

interface CustomerList {
  items: Customer[];
  total: number;
  page: number;
  pageSize: number;
}

interface NewCustomer {
  customerName: string;
  mobileNumber: string;
  email: string;
  preferredLanguage: string;
  contractNumber: string;
  contractAmount: string;
  pendingAmount: string;
  dueDate: string;
  paymentStatus: PaymentStatus;
  consentStatus: string;
  consentSource: string;
  customerNotes: string;
}

interface CustomerPayload {
  customerName: string;
  mobileNumber: string;
  email?: string | null;
  preferredLanguage?: string | null;
  contractNumber?: string | null;
  contractAmount?: number | null;
  pendingAmount?: number | null;
  dueDate?: string | null;
  paymentStatus?: PaymentStatus;
  consentStatus?: string | null;
  consentSource?: string | null;
  customerNotes?: string | null;
}

const initialForm: NewCustomer = {
  customerName: '',
  mobileNumber: '',
  email: '',
  preferredLanguage: 'Hindi',
  contractNumber: '',
  contractAmount: '',
  pendingAmount: '',
  dueDate: '',
  paymentStatus: 'PENDING',
  consentStatus: 'UNVERIFIED',
  consentSource: '',
  customerNotes: '',
};

const paymentStatuses: PaymentStatus[] = [
  'PENDING',
  'PROMISE_TO_PAY',
  'PAID',
  'AWAITING_VERIFICATION',
  'DISPUTED',
  'REFUSED',
];

export default function CustomersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [form, setForm] = useState(initialForm);
  const [formError, setFormError] = useState('');
  const [importMessage, setImportMessage] = useState('');

  const customerQuery = useQuery({
    queryKey: ['customers', search],
    queryFn: () => apiRequest<CustomerList>(`/customers?page=1&pageSize=50&search=${encodeURIComponent(search)}`),
  });

  const saveCustomer = useMutation({
    mutationFn: ({ customerId, customer }: { customerId: string | null; customer: CustomerPayload }) =>
      apiRequest<Customer>(customerId ? `/customers/${customerId}` : '/customers', {
        method: customerId ? 'PUT' : 'POST',
        body: JSON.stringify(customer),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setForm(initialForm);
      setEditingCustomerId(null);
      setShowForm(false);
    },
  });

  const importCustomers = useMutation({
    mutationFn: (customers: CustomerImportRow[]) =>
      apiRequest<{ imported: number }>('/customers/import', {
        method: 'POST',
        body: JSON.stringify({ customers }),
      }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setImportMessage(`Imported ${result.imported} customer${result.imported === 1 ? '' : 's'}.`);
    },
  });

  const archiveCustomer = useMutation({
    mutationFn: (id: string) => apiRequest<{ archived: boolean }>(`/customers/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    try {
      await saveCustomer.mutateAsync({
        customerId: editingCustomerId,
        customer: {
          ...form,
          customerName: form.customerName.trim(),
          mobileNumber: form.mobileNumber.trim(),
          email: form.email.trim() || null,
          preferredLanguage: form.preferredLanguage || null,
          contractNumber: form.contractNumber.trim() || null,
          contractAmount: form.contractAmount ? Number(form.contractAmount) : null,
          pendingAmount: form.pendingAmount ? Number(form.pendingAmount) : null,
          dueDate: form.dueDate || null,
          customerNotes: form.customerNotes.trim() || null,
          consentSource: form.consentSource.trim() || null,
        },
      });
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Unable to save customer');
    }
  }

  function editCustomer(customer: Customer) {
    setEditingCustomerId(customer.id);
    setForm({
      customerName: customer.customerName,
      mobileNumber: customer.mobileNumber,
      email: customer.email ?? '',
      preferredLanguage: customer.preferredLanguage ?? 'Hindi',
      contractNumber: customer.contractNumber ?? '',
      contractAmount: customer.contractAmount ?? '',
      pendingAmount: customer.pendingAmount ?? '',
      dueDate: customer.dueDate?.slice(0, 10) ?? '',
      paymentStatus: customer.paymentStatus,
      consentStatus: customer.consentStatus ?? 'UNVERIFIED',
      consentSource: customer.consentSource ?? '',
      customerNotes: customer.customerNotes ?? '',
    });
    setFormError('');
    setShowForm(true);
  }

  function updatePaymentStatus(value: string) {
    const paymentStatus = paymentStatuses.find((status) => status === value);
    if (paymentStatus) setForm((current) => ({ ...current, paymentStatus }));
  }

  function toggleCustomerForm() {
    if (showForm) {
      setShowForm(false);
      setEditingCustomerId(null);
      setForm(initialForm);
      setFormError('');
      return;
    }

    setEditingCustomerId(null);
    setForm(initialForm);
    setFormError('');
    setShowForm(true);
  }

  async function importCsv(file: File | undefined) {
    setImportMessage('');
    if (!file) return;
    try {
      const customers = parseCustomerCsv(await file.text());
      const result = await importCustomers.mutateAsync(customers);
      setImportMessage(`Imported ${result.imported} customer${result.imported === 1 ? '' : 's'}.`);
    } catch (caught) {
      setImportMessage(caught instanceof Error ? caught.message : 'Unable to import customers');
    }
  }

  async function archive(id: string) {
    if (!window.confirm('Archive this customer?')) return;
    try {
      await archiveCustomer.mutateAsync(id);
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Unable to archive customer');
    }
  }

  const customers = customerQuery.data?.items ?? [];

  return (
    <main className="min-h-screen bg-slate-100 lg:flex">
      <aside className="bg-slate-950 px-4 py-5 text-white lg:w-64 lg:px-5">
        <div className="flex items-center gap-3 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-500 font-bold">AC</div>
          <div><p className="font-semibold">AI Calling</p><p className="text-xs text-slate-400">Business workspace</p></div>
        </div>
        <nav className="mt-8 grid grid-cols-2 gap-1 lg:grid-cols-1">
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/dashboard">Dashboard</Link>
          <Link className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white" to="/customers">Customers</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/campaigns">Campaigns</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/calls">Call history</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/operations">Follow-ups & payments</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/ai-test">Test AI</Link>
          <Link className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900" to="/team">Team</Link>
        </nav>
      </aside>
      <section className="flex-1 p-4 md:p-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm text-slate-500">Workspace</p><h1 className="text-2xl font-bold text-slate-900">Customers</h1></div>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              {importCustomers.isPending ? 'Importing...' : 'Import CSV'}
              <input
                className="sr-only"
                type="file"
                accept=".csv,text/csv"
                disabled={importCustomers.isPending}
                onChange={(event) => {
                  void importCsv(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
            <button
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              onClick={toggleCustomerForm}
              type="button"
            >
              {showForm ? 'Cancel' : 'Add customer'}
            </button>
          </div>
        </header>
        <p className="mt-2 text-xs text-slate-500">CSV columns: customerName, mobileNumber; optional: email, preferredLanguage, contractNumber, pendingAmount, dueDate, consentStatus. Call consent defaults to unverified.</p>
        {importMessage && <p role="status" className={`mt-3 text-sm ${importCustomers.error ? 'text-red-700' : 'text-emerald-700'}`}>{importMessage}</p>}

        {showForm && (
          <form onSubmit={submit} className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">{editingCustomerId ? 'Edit customer' : 'New customer'}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm font-medium text-slate-700">Name
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={200} required value={form.customerName} onChange={(event) => setForm({ ...form, customerName: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Mobile number
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="tel" maxLength={32} required value={form.mobileNumber} onChange={(event) => setForm({ ...form, mobileNumber: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Email
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Preferred language
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" value={form.preferredLanguage} onChange={(event) => setForm({ ...form, preferredLanguage: event.target.value })}>
                  {['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'].map((language) => <option key={language}>{language}</option>)}
                </select>
              </label>
              {form.consentStatus === 'CONSENTED' && (
                <label className="text-sm font-medium text-slate-700">Consent source (required)
                  <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={200} required value={form.consentSource} onChange={(event) => setForm({ ...form, consentSource: event.target.value })} placeholder="e.g. signed form, website opt-in" />
                </label>
              )}
              <label className="text-sm font-medium text-slate-700">Contract number
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={100} value={form.contractNumber} onChange={(event) => setForm({ ...form, contractNumber: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Contract amount (INR)
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min="0" step="0.01" value={form.contractAmount} onChange={(event) => setForm({ ...form, contractAmount: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Pending amount (INR)
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min="0" step="0.01" value={form.pendingAmount} onChange={(event) => setForm({ ...form, pendingAmount: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Payment status
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" value={form.paymentStatus} onChange={(event) => updatePaymentStatus(event.target.value)}>
                  {paymentStatuses.map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Due date
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Calling consent
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" value={form.consentStatus} onChange={(event) => setForm({ ...form, consentStatus: event.target.value })}>
                  <option value="UNVERIFIED">Not verified</option>
                  <option value="CONSENTED">Consent verified</option>
                  <option value="OPTED_OUT">Opted out</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Customer notes
                <textarea className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={2000} rows={2} value={form.customerNotes} onChange={(event) => setForm({ ...form, customerNotes: event.target.value })} />
              </label>
            </div>
            {formError && <p role="alert" className="mt-4 text-sm text-red-700">{formError}</p>}
            <button className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={saveCustomer.isPending}>
              {saveCustomer.isPending ? 'Saving...' : editingCustomerId ? 'Save changes' : 'Save customer'}
            </button>
          </form>
        )}

        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <label className="block max-w-md text-sm font-medium text-slate-700">Search customers
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="Name, mobile, or email" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          {customerQuery.isLoading && <p className="mt-6 text-sm text-slate-500">Loading customers...</p>}
          {customerQuery.error && <p role="alert" className="mt-6 text-sm text-red-700">{customerQuery.error.message}</p>}
          {archiveCustomer.error && <p role="alert" className="mt-4 text-sm text-red-700">{archiveCustomer.error.message}</p>}
          {!customerQuery.isLoading && !customerQuery.error && customers.length === 0 && (
            <p className="mt-6 text-sm text-slate-500">No customers found. Add a customer to get started.</p>
          )}
          {customers.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr><th className="px-3 py-3">Customer</th><th className="px-3 py-3">Mobile</th><th className="px-3 py-3">Pending (INR)</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Call consent</th><th className="px-3 py-3">Due date</th><th className="px-3 py-3">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.map((customer) => (
                    <tr key={customer.id}>
                      <td className="px-3 py-3"><p className="font-medium text-slate-900">{customer.customerName}</p><p className="text-xs text-slate-500">{customer.email ?? 'No email'}</p></td>
                      <td className="px-3 py-3">{customer.mobileNumber}</td>
                      <td className="px-3 py-3">{customer.pendingAmount ?? '—'}</td>
                      <td className="px-3 py-3">{customer.paymentStatus.replaceAll('_', ' ')}</td>
                      <td className="px-3 py-3">{customer.consentStatus ?? 'UNVERIFIED'}</td>
                      <td className="px-3 py-3">{customer.dueDate ? new Date(customer.dueDate).toLocaleDateString() : '—'}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <button className="font-medium text-brand-700 hover:underline" type="button" onClick={() => editCustomer(customer)}>Edit</button>
                          <button className="font-medium text-red-700 hover:underline" type="button" onClick={() => void archive(customer.id)}>Archive</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-slate-500">{customerQuery.data?.total ?? customers.length} customers</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
