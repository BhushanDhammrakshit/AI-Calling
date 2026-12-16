import { FormEvent, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { CustomerImportRow, parseCustomerCsv } from '../lib/customer-import';
import InternalLayout from '../components/InternalLayout';
import { StatCard, StatusPill, statusTone } from '../components/InternalUi';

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
  purchaseDescription: string | null;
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
  purchaseDescription: string;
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
  purchaseDescription?: string | null;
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
  purchaseDescription: '',
  pendingAmount: '',
  dueDate: '',
  paymentStatus: 'PENDING',
  consentStatus: 'CONSENTED',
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
  const [callMessage, setCallMessage] = useState('');
  const callInProgress = useRef(false);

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

  const callCustomer = useMutation({
    mutationFn: async (customer: Customer) => {
      const draft = await apiRequest<{ id: string; recipientCount: number }>('/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: `Direct call - ${customer.customerName}`.slice(0, 100),
          script: 'Politely discuss the customer’s pending payment, understand their situation, and capture any commitment or callback request. Be respectful and do not make promises that require staff approval.',
          language: customer.preferredLanguage || 'Hindi',
          customerIds: [customer.id],
        }),
      });
      if (draft.recipientCount !== 1) {
        throw new Error('The call was not started because the campaign did not contain exactly one customer.');
      }
      return apiRequest<{ queuedCalls: number }>(`/campaigns/${draft.id}/start`, { method: 'POST' });
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['calls'] });
      await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setCallMessage(`${result.queuedCalls} call queued. Check call history for status.`);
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
          purchaseDescription: form.purchaseDescription.trim() || null,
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
      purchaseDescription: customer.purchaseDescription ?? '',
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

  async function callNow(customer: Customer) {
    if (callInProgress.current) return;
    if (customer.consentStatus !== 'CONSENTED') {
      setCallMessage('Record verified call consent before calling this customer.');
      return;
    }
    if (!window.confirm(`Start an AI call to ${customer.customerName} at ${customer.mobileNumber}?`)) return;
    callInProgress.current = true;
    setCallMessage('');
    try {
      await callCustomer.mutateAsync(customer);
    } catch (caught) {
      setCallMessage(caught instanceof Error ? caught.message : 'Unable to start customer call');
    } finally {
      callInProgress.current = false;
    }
  }

  const customers = customerQuery.data?.items ?? [];

  return (
    <InternalLayout
      active="customers"
      eyebrow="People"
      title="Customers"
      actions={
        <>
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
              className="internal-primary-button"
              onClick={toggleCustomerForm}
              type="button"
            >
              {showForm ? 'Cancel' : '+ New customer'}
            </button>
        </>
      }
    >
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <StatCard label="Total customers" value={customerQuery.data?.total ?? customers.length} />
          <StatCard label="Consent verified" value={customers.filter((customer) => customer.consentStatus === 'CONSENTED').length} />
          <StatCard label="Opted out" value={customers.filter((customer) => customer.consentStatus === 'OPTED_OUT').length} />
        </div>
        <p className="mt-2 text-xs text-slate-500">CSV columns: customerName, mobileNumber; optional: email, preferredLanguage, contractNumber, purchaseDescription, pendingAmount, dueDate, consentStatus. Call consent defaults to consent verified for new customers.</p>
        {importMessage && <p role="status" className={`mt-3 text-sm ${importCustomers.error ? 'text-red-700' : 'text-emerald-700'}`}>{importMessage}</p>}
        {callMessage && <p role="status" className={`mt-3 text-sm ${callCustomer.error ? 'text-red-700' : 'text-emerald-700'}`}>{callMessage}</p>}

        {showForm && (
          <form onSubmit={submit} className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">{editingCustomerId ? 'Edit customer' : 'New customer'}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm font-medium text-slate-700">Name <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={200} required value={form.customerName} onChange={(event) => setForm({ ...form, customerName: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Mobile number <span className="text-red-600">*</span>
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
                <label className="text-sm font-medium text-slate-700">Consent source <span className="text-red-600">*</span>
                  <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={200} required value={form.consentSource} onChange={(event) => setForm({ ...form, consentSource: event.target.value })} placeholder="e.g. signed form, website opt-in" />
                </label>
              )}
              <label className="text-sm font-medium text-slate-700">Contract number
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={100} value={form.contractNumber} onChange={(event) => setForm({ ...form, contractNumber: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">Contract amount (INR)
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min="0" step="0.01" value={form.contractAmount} onChange={(event) => setForm({ ...form, contractAmount: event.target.value })} />
              </label>
              <label className="text-sm font-medium text-slate-700">What the customer bought
                <textarea className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={2000} rows={2} value={form.purchaseDescription} onChange={(event) => setForm({ ...form, purchaseDescription: event.target.value })} placeholder="e.g. 2 Ayurveda medicine packages" />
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
            <button className="internal-primary-button mt-4 disabled:opacity-60" type="submit" disabled={saveCustomer.isPending}>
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
                      <td className="px-3 py-3"><StatusPill tone={statusTone(customer.paymentStatus)}>{customer.paymentStatus.replaceAll('_', ' ')}</StatusPill></td>
                      <td className="px-3 py-3"><StatusPill tone={statusTone(customer.consentStatus ?? 'UNVERIFIED')}>{customer.consentStatus ?? 'UNVERIFIED'}</StatusPill></td>
                      <td className="px-3 py-3">{customer.dueDate ? new Date(customer.dueDate).toLocaleDateString() : '—'}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <button
                            className="font-medium text-emerald-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
                            type="button"
                            onClick={() => void callNow(customer)}
                            disabled={callCustomer.isPending || customer.consentStatus !== 'CONSENTED'}
                            title={customer.consentStatus === 'CONSENTED' ? 'Start an AI call now' : 'Verified call consent is required'}
                          >
                            {callCustomer.isPending ? 'Calling...' : 'Call now'}
                          </button>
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
    </InternalLayout>
  );
}
