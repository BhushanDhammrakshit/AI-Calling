import { useConfirmation } from '../components/Confirmation';
import { FormEvent, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileUp, Search, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatMoney, formatStatus } from '../lib/formatters';
import { canViewAIDebug, isViewer } from '../lib/user-role';
import {
  CustomerCsvField,
  CustomerCsvMapping,
  CustomerCsvPreview,
  CustomerImportRow,
  previewCustomerCsv,
  readCustomerCsvHeaders,
} from '../lib/customer-import';
import InternalLayout from '../components/InternalLayout';
import {
  Button,
  Card,
  DateText,
  Dialog,
  Drawer,
  EmptyState,
  Input,
  MoneyText,
  PhoneText,
  Select,
  Skeleton,
  StatCard,
  StatusBadge,
} from '../components/InternalUi';

type PaymentStatus = 'PENDING' | 'PROMISE_TO_PAY' | 'PAID' | 'AWAITING_VERIFICATION' | 'DISPUTED' | 'REFUSED';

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
  consentRecordedAt?: string | null;
  optedOutAt?: string | null;
  customerNotes: string | null;
  createdAt: string;
}

interface CustomerList {
  items: Customer[];
  total: number;
  page: number;
  pageSize: number;
}

interface CustomerForm {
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

interface CustomerCall {
  id: string;
  status: string;
  outcomeType: string | null;
  outcome: string | null;
  initiatedAt: string | null;
  createdAt: string;
  summary: string | null;
  customer: { id: string };
}

const initialForm: CustomerForm = {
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
  consentStatus: 'UNVERIFIED',
  consentSource: '',
  customerNotes: '',
};

const paymentStatuses: PaymentStatus[] = ['PENDING', 'PROMISE_TO_PAY', 'PAID', 'AWAITING_VERIFICATION', 'DISPUTED', 'REFUSED'];
const importFields: Array<{ field: CustomerCsvField; label: string; required?: boolean }> = [
  { field: 'customerName', label: 'Customer name', required: true },
  { field: 'mobileNumber', label: 'Mobile number', required: true },
  { field: 'email', label: 'Email' },
  { field: 'preferredLanguage', label: 'Preferred language' },
  { field: 'contractNumber', label: 'Contract number' },
  { field: 'purchaseDescription', label: 'Purchase description' },
  { field: 'pendingAmount', label: 'Pending amount' },
  { field: 'dueDate', label: 'Due date' },
  { field: 'consentSource', label: 'Consent source' },
  { field: 'consentStatus', label: 'Consent status' },
];

function inferMapping(headers: string[]): CustomerCsvMapping {
  const normalize = (value: string) => value.toLowerCase().replace(/[\s_-]/g, '');
  return Object.fromEntries(importFields.flatMap(({ field }) => {
    const header = headers.find((candidate) => normalize(candidate) === normalize(field));
    return header ? [[field, header]] : [];
  })) as CustomerCsvMapping;
}

function customerPayload(form: CustomerForm): CustomerPayload {
  return {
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
  };
}

function CustomerFormFields({ form, update }: { form: CustomerForm; update: <K extends keyof CustomerForm>(field: K, value: CustomerForm[K]) => void }) {
  return (
    <div className="pl-form-grid">
      <label><span>Name<span className="pl-required-mark" aria-hidden="true">&nbsp;*</span></span><Input autoFocus maxLength={200} required value={form.customerName} onChange={(event) => update('customerName', event.target.value)} /></label>
      <label><span>Mobile number<span className="pl-required-mark" aria-hidden="true">&nbsp;*</span></span><Input type="tel" maxLength={32} required value={form.mobileNumber} onChange={(event) => update('mobileNumber', event.target.value)} /></label>
      <label>Email<Input type="email" maxLength={254} value={form.email} onChange={(event) => update('email', event.target.value)} /></label>
      <label>Preferred language<Select value={form.preferredLanguage} onChange={(event) => update('preferredLanguage', event.target.value)}>
        {['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'].map((language) => <option key={language}>{language}</option>)}
      </Select></label>
      <label>Consent status<Select value={form.consentStatus} onChange={(event) => update('consentStatus', event.target.value)}>
        <option value="UNVERIFIED">Not verified</option><option value="CONSENTED">Consent verified</option><option value="OPTED_OUT">Opted out</option>
      </Select></label>
      {form.consentStatus === 'CONSENTED' && <label><span>Consent source<span className="pl-required-mark" aria-hidden="true">&nbsp;*</span></span><Input required maxLength={200} value={form.consentSource} onChange={(event) => update('consentSource', event.target.value)} placeholder="Signed form, website opt-in…" /></label>}
      <label>Contract number<Input maxLength={100} value={form.contractNumber} onChange={(event) => update('contractNumber', event.target.value)} /></label>
      <label>Contract amount<Input type="number" min="0" step="0.01" value={form.contractAmount} onChange={(event) => update('contractAmount', event.target.value)} /></label>
      <label>Pending amount<Input type="number" min="0" step="0.01" value={form.pendingAmount} onChange={(event) => update('pendingAmount', event.target.value)} /></label>
      <label>Due date<Input type="date" value={form.dueDate} onChange={(event) => update('dueDate', event.target.value)} /></label>
      <label className="pl-form-grid__wide">What the customer bought<Input maxLength={2000} value={form.purchaseDescription} onChange={(event) => update('purchaseDescription', event.target.value)} /></label>
      <label>Payment status<Select value={form.paymentStatus} onChange={(event) => update('paymentStatus', event.target.value as PaymentStatus)}>
        {paymentStatuses.map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}
      </Select></label>
      <label className="pl-form-grid__wide">Customer notes<Input maxLength={2000} value={form.customerNotes} onChange={(event) => update('customerNotes', event.target.value)} /></label>
    </div>
  );
}

function CustomerDetailDrawer({
  customerId,
  onClose,
  onEdit,
  onCall,
}: {
  customerId: string | null;
  onClose: () => void;
  onEdit: (customer: Customer) => void;
  onCall: (customer: Customer) => void;
}) {
  const customerQuery = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => apiRequest<Customer>(`/customers/${encodeURIComponent(customerId ?? '')}`),
    enabled: Boolean(customerId),
  });
  const callsQuery = useQuery({
    queryKey: ['calls'],
    queryFn: () => apiRequest<CustomerCall[]>('/calls?limit=100'),
    enabled: Boolean(customerId),
  });
  const followUpsQuery = useQuery({
    queryKey: ['follow-ups'],
    queryFn: () => apiRequest<Array<{ id: string; customer: { id: string }; dueAt: string; status: string; note: string | null }>>('/follow-ups'),
    enabled: Boolean(customerId),
  });
  const commitmentsQuery = useQuery({
    queryKey: ['payment-commitments'],
    queryFn: () => apiRequest<Array<{ id: string; customer: { id: string }; amount: string; promisedAt: string; status: string }>>('/payment-commitments'),
    enabled: Boolean(customerId),
  });
  const customer = customerQuery.data;
  const timeline = useMemo(() => {
    if (!customerId) return [];
    return [
      ...(callsQuery.data ?? []).filter((call) => call.customer.id === customerId).map((call) => ({ id: call.id, date: call.initiatedAt ?? call.createdAt, label: `Call · ${formatStatus(call.outcomeType ?? call.outcome ?? call.status)}`, note: call.summary })),
      ...(followUpsQuery.data ?? []).filter((item) => item.customer.id === customerId).map((item) => ({ id: item.id, date: item.dueAt, label: `Follow-up · ${formatStatus(item.status)}`, note: item.note })),
      ...(commitmentsQuery.data ?? []).filter((item) => item.customer.id === customerId).map((item) => ({ id: item.id, date: item.promisedAt, label: `Promise · ${formatStatus(item.status)}`, note: formatMoney(item.amount) })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [customerId, callsQuery.data, followUpsQuery.data, commitmentsQuery.data]);
  const isRestricted = isViewer();

  return (
    <Drawer open={Boolean(customerId)} title={customer?.customerName ?? 'Customer details'} onClose={onClose}>
      {customerQuery.isLoading && <div className="pl-detail-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {customerQuery.error && <div className="pl-inline-error" role="alert">{customerQuery.error.message} <button type="button" onClick={() => void customerQuery.refetch()}>Retry</button></div>}
      {customer && (
        <div className="pl-customer-detail">
          <div className="pl-customer-detail__identity"><span className="pl-call-avatar"><UserPlus size={19} /></span><div><h3>{customer.customerName}</h3><p><PhoneText value={customer.mobileNumber} masked={isRestricted} /> · {customer.email ?? 'No email'}</p></div></div>
          <div className="pl-customer-detail__actions">
            <Button type="button" onClick={() => onCall(customer)} disabled={customer.consentStatus !== 'CONSENTED'}>Call now</Button>
            <Button variant="secondary" type="button" onClick={() => onEdit(customer)}>Edit customer</Button>
            <Link className="pl-button pl-button--secondary" to={`/operations?customerId=${encodeURIComponent(customer.id)}`}>Schedule follow-up</Link>
          </div>
          <Card className="pl-detail-card"><header className="pl-detail-card__header"><div><h2>Balance & consent</h2><p>Customer account details</p></div></header>
            <dl className="pl-extracted-data">
              <div><dt>Pending balance</dt><dd><MoneyText value={customer.pendingAmount} /></dd></div>
              <div><dt>Due date</dt><dd><DateText dateOnly value={customer.dueDate} /></dd></div>
              <div><dt>Payment status</dt><dd><StatusBadge value={customer.paymentStatus} /></dd></div>
              <div><dt>Call consent</dt><dd><StatusBadge value={customer.consentStatus ?? 'UNVERIFIED'} /></dd></div>
              <div><dt>Consent recorded</dt><dd><DateText value={customer.consentRecordedAt} /></dd></div>
              <div><dt>Consent source</dt><dd>{customer.consentSource ?? 'Not recorded'}</dd></div>
            </dl>
            <p className="pl-action-api-note">Consent history is not included in the current API response.</p>
          </Card>
          <Card className="pl-detail-card"><header className="pl-detail-card__header"><div><h2>Customer timeline</h2><p>Calls, promises, and follow-ups</p></div></header>
            {callsQuery.isLoading || followUpsQuery.isLoading || commitmentsQuery.isLoading ? <div className="pl-detail-loading"><Skeleton /><Skeleton /></div> :
              callsQuery.error || followUpsQuery.error || commitmentsQuery.error ? <div className="pl-inline-error" role="alert">Couldn’t load the full timeline.</div> :
              timeline.length ? <ol className="pl-customer-timeline">{timeline.map((item) => <li key={item.id}><strong>{item.label}</strong><DateText value={item.date} />{item.note && <p>{item.note}</p>}</li>)}</ol> :
                <EmptyState title="No activity yet" description="Calls, promises, and follow-ups will appear here." />}
          </Card>
          {customer.customerNotes && <Card className="pl-detail-card pl-customer-notes"><h2>Staff notes</h2><p>{customer.customerNotes}</p></Card>}
        </div>
      )}
    </Drawer>
  );
}

export default function CustomersPage() {
  const confirmAction = useConfirmation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [consentFilter, setConsentFilter] = useState('all');
  const [dueDateFrom, setDueDateFrom] = useState('');
  const [dueDateTo, setDueDateTo] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [detailCustomerId, setDetailCustomerId] = useState<string | null>(null);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [form, setForm] = useState<CustomerForm>(initialForm);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [importContent, setImportContent] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importMapping, setImportMapping] = useState<CustomerCsvMapping>({});
  const [importPreview, setImportPreview] = useState<CustomerCsvPreview | null>(null);
  const [importError, setImportError] = useState('');
  const [campaignName, setCampaignName] = useState('');
  const [campaignLanguage, setCampaignLanguage] = useState('Hindi');
  const [campaignScript, setCampaignScript] = useState('');
  const restricted = isViewer();
  const canManage = canViewAIDebug() || !restricted;

  const customerQuery = useQuery({
    queryKey: ['customers', search, page],
    queryFn: () => apiRequest<CustomerList>(`/customers?page=${page}&pageSize=25&search=${encodeURIComponent(search)}`),
    placeholderData: (previous) => previous,
  });
  const pageCustomers = customerQuery.data?.items ?? [];
  const filteredCustomers = useMemo(() => pageCustomers.filter((customer) => {
    const dueDate = customer.dueDate?.slice(0, 10) ?? '';
    return (paymentFilter === 'all' || customer.paymentStatus === paymentFilter)
      && (languageFilter === 'all' || customer.preferredLanguage === languageFilter)
      && (consentFilter === 'all' || (customer.consentStatus ?? 'UNVERIFIED') === consentFilter)
      && (!dueDateFrom || (dueDate && dueDate >= dueDateFrom))
      && (!dueDateTo || (dueDate && dueDate <= dueDateTo));
  }), [pageCustomers, paymentFilter, languageFilter, consentFilter, dueDateFrom, dueDateTo]);

  const saveCustomer = useMutation({
    mutationFn: ({ id, payload }: { id: string | null; payload: CustomerPayload }) =>
      apiRequest<Customer>(id ? `/customers/${encodeURIComponent(id)}` : '/customers', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setFormOpen(false);
      setEditingCustomerId(null);
      setForm(initialForm);
      setMessage('Customer saved.');
    },
  });
  const importCustomers = useMutation({
    mutationFn: (customers: CustomerImportRow[]) => apiRequest<{ imported: number }>('/customers/import', {
      method: 'POST',
      body: JSON.stringify({ customers }),
    }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setMessage(`Imported ${result.imported} customer${result.imported === 1 ? '' : 's'}.`);
      setImportOpen(false);
      setImportContent('');
      setImportPreview(null);
    },
  });
  const archiveCustomers = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) {
        await apiRequest<{ archived: boolean }>(`/customers/${encodeURIComponent(id)}`, { method: 'DELETE' });
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      setSelectedIds([]);
      setMessage('Selected customers archived.');
    },
  });
  const startQuickCall = useMutation({
    mutationFn: async (customers: Customer[]) => {
      const language = customers[0]?.preferredLanguage || 'Hindi';
      if (customers.some((customer) => (customer.preferredLanguage || 'Hindi') !== language)) {
        throw new Error('Select customers who share a language to call them together.');
      }
      const draft = await apiRequest<{ id: string; recipientCount: number }>('/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: `Direct call - ${customers.length} customers`.slice(0, 100),
          script: 'Politely discuss the customer’s pending payment, understand their situation, and capture any commitment or callback request. Be respectful and do not make promises that require staff approval.',
          language,
          customerIds: customers.map((customer) => customer.id),
        }),
      });
      if (draft.recipientCount !== customers.length) throw new Error('The selected customers were not all added to the call.');
      return apiRequest<{ queuedCalls: number }>(`/campaigns/${encodeURIComponent(draft.id)}/start`, { method: 'POST' });
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['calls'] }),
        queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      ]);
      setSelectedIds([]);
      setMessage(`${result.queuedCalls} quick call${result.queuedCalls === 1 ? '' : 's'} queued.`);
    },
  });
  const createCampaign = useMutation({
    mutationFn: () => apiRequest<{ id: string }>('/campaigns', {
      method: 'POST',
      body: JSON.stringify({ name: campaignName, script: campaignScript, language: campaignLanguage, customerIds: selectedIds }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      setCampaignOpen(false);
      setSelectedIds([]);
      navigate('/campaigns');
    },
  });

  function updateForm<K extends keyof CustomerForm>(field: K, value: CustomerForm[K]) {
    setForm((current) => ({ ...current, [field]: value }));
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
    setDetailCustomerId(null);
    setFormOpen(true);
  }

  async function submitCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    try {
      await saveCustomer.mutateAsync({ id: editingCustomerId, payload: customerPayload(form) });
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Unable to save customer');
    }
  }

  async function chooseImportFile(file: File | undefined) {
    setImportError('');
    setImportPreview(null);
    if (!file) return;
    try {
      const content = await file.text();
      const headers = readCustomerCsvHeaders(content);
      setImportContent(content);
      setImportFileName(file.name);
      setImportMapping(inferMapping(headers));
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : 'Unable to read the CSV file');
    }
  }

  function previewImport() {
    setImportError('');
    try {
      setImportPreview(previewCustomerCsv(importContent, importMapping));
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : 'Unable to preview this CSV');
    }
  }

  async function confirmImport() {
    if (!importPreview || importPreview.customers.length === 0) return;
    try {
      await importCustomers.mutateAsync(importPreview.customers);
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : 'Unable to import customers');
    }
  }

  async function callCustomer(customer: Customer) {
    if (customer.consentStatus !== 'CONSENTED' || customer.optedOutAt) {
      setMessage('Verified call consent is required before calling this customer.');
      return;
    }
    if (!(await confirmAction({
      kind: 'call', title: 'Start a call?', action: 'Start call',
      message: `This will place a real AI call to ${customer.customerName} at ${customer.mobileNumber}.`,
    }))) return;
    try {
      await startQuickCall.mutateAsync([customer]);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to start the call');
    }
  }

  async function archiveSelected() {
    if (!(await confirmAction({
      kind: 'archive', title: 'Archive customers?', action: 'Archive',
      message: `This will archive ${selectedIds.length} selected customer${selectedIds.length === 1 ? '' : 's'}.`,
    }))) return;
    try {
      await archiveCustomers.mutateAsync(selectedIds);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to archive the selected customers');
    }
  }

  const selectedCustomers = pageCustomers.filter((customer) => selectedIds.includes(customer.id));
  const allPageSelected = pageCustomers.length > 0 && pageCustomers.every((customer) => selectedIds.includes(customer.id));
  const totalPages = Math.max(1, Math.ceil((customerQuery.data?.total ?? 0) / (customerQuery.data?.pageSize ?? 25)));
  const previewHeaders = importPreview?.headers ?? [];
  const previewRows = importPreview?.rows ?? [];

  return (
    <InternalLayout
      actions={<>
        <Button variant="secondary" type="button" onClick={() => { setImportOpen(true); setImportError(''); }}><FileUp size={15} /> Import CSV</Button>
        {canManage && <Button type="button" onClick={() => { setEditingCustomerId(null); setForm(initialForm); setFormOpen(true); }}><UserPlus size={15} /> Add customer</Button>}
      </>}
    >
      {message && <div className={`pl-toast-message${message.includes('Unable') || message.includes('required') ? ' pl-toast-message--error' : ''}`} role="status">{message}<button type="button" onClick={() => setMessage('')} aria-label="Dismiss message"><X size={14} /></button></div>}
      <div className="pl-kpi-strip pl-customer-kpis">
        <StatCard loading={customerQuery.isLoading} label="Customers" value={customerQuery.data?.total ?? '\u2014'} />
        <StatCard loading={customerQuery.isLoading} label="Verified consent" value={pageCustomers.filter((customer) => customer.consentStatus === 'CONSENTED').length} caption="On this page" />
        <StatCard loading={customerQuery.isLoading} label="Opted out" value={pageCustomers.filter((customer) => customer.consentStatus === 'OPTED_OUT').length} caption="On this page" tone="warning" />
      </div>

      <div className="pl-customer-toolbar">
        <label className="pl-search-field"><Search size={15} /><Input aria-label="Search customers" placeholder="Search name, mobile, or email" value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} /></label>
        <Select aria-label="Filter payment status" value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}>
          <option value="all">All payment statuses</option>{paymentStatuses.map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}
        </Select>
        <Select aria-label="Filter language" value={languageFilter} onChange={(event) => setLanguageFilter(event.target.value)}>
          <option value="all">All languages</option>{['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'].map((language) => <option key={language}>{language}</option>)}
        </Select>
        <Select aria-label="Filter consent" value={consentFilter} onChange={(event) => setConsentFilter(event.target.value)}>
          <option value="all">All consent</option><option value="CONSENTED">Verified</option><option value="UNVERIFIED">Not verified</option><option value="OPTED_OUT">Opted out</option>
        </Select>
        <Input type="date" aria-label="Due date from" value={dueDateFrom} onChange={(event) => setDueDateFrom(event.target.value)} />
        <Input type="date" aria-label="Due date to" value={dueDateTo} onChange={(event) => setDueDateTo(event.target.value)} />
      </div>
      {selectedIds.length > 0 && canManage && (
        <div className="pl-bulk-toolbar">
          <strong>{selectedIds.length} selected</strong>
          <Button variant="secondary" type="button" onClick={() => {
            setCampaignName(`Payment follow-up · ${selectedIds.length} customers`);
            setCampaignLanguage(selectedCustomers[0]?.preferredLanguage || 'Hindi');
            setCampaignOpen(true);
          }}>Create campaign</Button>
          <Button variant="secondary" type="button" disabled={startQuickCall.isPending || selectedCustomers.length !== selectedIds.length || selectedCustomers.some((customer) => customer.consentStatus !== 'CONSENTED' || Boolean(customer.optedOutAt))} title="All selected customers must have recorded consent and share a language." onClick={async () => {
            if (await confirmAction({
              kind: 'call', title: 'Start calls?', action: 'Start calls',
              message: `This will place real AI calls to ${selectedCustomers.length} selected customers.`,
            })) void startQuickCall.mutateAsync(selectedCustomers).catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Unable to start calls'));
          }}>Call now</Button>
          <Button variant="danger" type="button" disabled={archiveCustomers.isPending} onClick={() => void archiveSelected()}>Archive</Button>
        </div>
      )}

      {customerQuery.isLoading && <div className="pl-list-skeleton" role="status" aria-label="Loading customers">{[1, 2, 3, 4].map((item) => <Skeleton key={item} />)}</div>}
      {customerQuery.error && <div className="pl-error-banner" role="alert"><span>{customerQuery.error.message}</span><button type="button" onClick={() => void customerQuery.refetch()}>Try again</button></div>}
      {customerQuery.data && filteredCustomers.length === 0 && (
        <EmptyState title={customerQuery.data.total === 0 ? 'No customers yet' : 'No customers match these filters'} description={customerQuery.data.total === 0 ? 'Add your first customer or import a CSV to get started.' : 'Change a filter or search term to find a customer.'} action={customerQuery.data.total === 0 && canManage ? <Button type="button" onClick={() => setFormOpen(true)}>Add customer</Button> : undefined} />
      )}
      {filteredCustomers.length > 0 && (
        <div className="pl-customer-table-wrap">
          <div className="pl-customer-table-scroll"><table className="pl-customer-table">
            <thead><tr>
              <th><input type="checkbox" aria-label="Select all customers on this page" checked={allPageSelected} onChange={(event) => setSelectedIds((current) => event.target.checked ? Array.from(new Set([...current, ...pageCustomers.map((customer) => customer.id)])) : current.filter((id) => !pageCustomers.some((customer) => customer.id === id)))} /></th>
              <th>Customer</th><th>Balance</th><th>Status</th><th>Consent</th><th>Due date</th><th>Language</th><th>Actions</th>
            </tr></thead>
            <tbody>{filteredCustomers.map((customer) => (
              <tr key={customer.id}>
                <td><input type="checkbox" aria-label={`Select ${customer.customerName}`} checked={selectedIds.includes(customer.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, customer.id] : current.filter((id) => id !== customer.id))} /></td>
                <td><button className="pl-customer-name" type="button" onClick={() => setDetailCustomerId(customer.id)}><strong>{customer.customerName}</strong><small><PhoneText value={customer.mobileNumber} masked={restricted} />{customer.email ? ` · ${customer.email}` : ''}</small></button></td>
                <td><MoneyText value={customer.pendingAmount} /></td>
                <td><StatusBadge value={customer.paymentStatus} /></td>
                <td><StatusBadge value={customer.consentStatus ?? 'UNVERIFIED'} /></td>
                <td><DateText dateOnly value={customer.dueDate} /></td>
                <td>{customer.preferredLanguage ?? '—'}</td>
                <td><div className="pl-row-actions">
                  {canManage && <button type="button" onClick={() => void callCustomer(customer)} disabled={startQuickCall.isPending || customer.consentStatus !== 'CONSENTED' || Boolean(customer.optedOutAt)} aria-label={`Call ${customer.customerName}`} title={customer.consentStatus === 'CONSENTED' ? 'Call now' : 'Verified consent is required'}>Call</button>}
                  {canManage && <button type="button" onClick={() => editCustomer(customer)} aria-label={`Edit ${customer.customerName}`}>Edit</button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
          <footer className="pl-customer-pagination">
            <span>{(customerQuery.data?.total ?? 0).toLocaleString('en-IN')} customers · Page filters apply to these results</span>
            <div><button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} aria-label="Previous customer page"><ArrowLeft size={15} /></button><span>{page} of {totalPages}</span><button type="button" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} aria-label="Next customer page"><ArrowRight size={15} /></button></div>
          </footer>
        </div>
      )}

      <Dialog className="pl-dialog--customer-form" open={formOpen} title={editingCustomerId ? 'Edit customer' : 'Add customer'} onClose={() => setFormOpen(false)}>
        <form className="pl-dialog-form" onSubmit={(event) => void submitCustomer(event)}>
          <CustomerFormFields form={form} update={updateForm} />
          {formError && <p role="alert" className="pl-form-error">{formError}</p>}
          <footer><Button variant="secondary" type="button" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit" disabled={saveCustomer.isPending}>{saveCustomer.isPending ? 'Saving…' : editingCustomerId ? 'Save changes' : 'Create customer'}</Button></footer>
        </form>
      </Dialog>

      <Dialog open={importOpen} title="Import customers" onClose={() => setImportOpen(false)}>
        <div className="pl-import-wizard">
          {!importContent && (
            <label className="pl-import-upload"><FileUp size={22} /><strong>Choose a CSV file</strong><span>Up to 500 customers. Call consent defaults to unverified.</span><input type="file" accept=".csv,text/csv" onChange={(event) => void chooseImportFile(event.target.files?.[0])} /></label>
          )}
          {importContent && <>
            <div className="pl-import-file"><FileUp size={15} /><strong>{importFileName}</strong><button type="button" onClick={() => { setImportContent(''); setImportPreview(null); }}>Replace file</button></div>
            <p className="pl-import-step">Map your CSV columns to customer fields</p>
            <div className="pl-import-mapping">{importFields.map(({ field, label, required }) => (
              <label key={field}><span>{label}{required && <span className="pl-required-mark" aria-hidden="true">&nbsp;*</span>}</span>
                <Select aria-label={`Map ${label}`} value={importMapping[field] ?? ''} onChange={(event) => setImportMapping((current) => ({ ...current, [field]: event.target.value || undefined }))}>
                  <option value="">Skip column</option>{previewHeaders.map((header, index) => <option key={`${header}-${index}`} value={header}>{header || `Column ${index + 1}`}</option>)}
                </Select>
              </label>
            ))}</div>
            {importPreview && <div className="pl-import-preview">
              <div className="pl-import-preview__summary"><strong>{importPreview.customers.length} rows ready</strong><span>{importPreview.rows.filter((row) => row.error).length} rows need attention and will be skipped.</span></div>
              <div className="pl-import-preview__table"><table><thead><tr><th>Row</th><th>Customer name</th><th>Mobile</th><th>Pending amount</th><th>Validation</th></tr></thead><tbody>
                {previewRows.slice(0, 25).map((row) => <tr key={row.rowNumber} className={row.error ? 'has-error' : ''}><td>{row.rowNumber}</td><td>{row.values[previewHeaders.indexOf(importMapping.customerName ?? '')] ?? ''}</td><td>{row.values[previewHeaders.indexOf(importMapping.mobileNumber ?? '')] ?? ''}</td><td>{row.values[previewHeaders.indexOf(importMapping.pendingAmount ?? '')] ?? ''}</td><td>{row.error ?? 'Ready'}</td></tr>)}
              </tbody></table></div>
            </div>}
          </>}
          {importError && <p className="pl-form-error" role="alert">{importError}</p>}
          {importCustomers.error && <p className="pl-form-error" role="alert">{importCustomers.error.message}</p>}
          <footer>
            <Button variant="secondary" type="button" onClick={() => setImportOpen(false)}>Cancel</Button>
            {importContent && !importPreview && <Button type="button" onClick={previewImport}>Preview rows</Button>}
            {importPreview && <Button type="button" disabled={!importPreview.customers.length || importCustomers.isPending} onClick={() => void confirmImport()}>{importCustomers.isPending ? 'Importing…' : `Import ${importPreview.customers.length} valid rows`}</Button>}
          </footer>
        </div>
      </Dialog>

      <Dialog open={campaignOpen} title="Create campaign from selected customers" onClose={() => setCampaignOpen(false)}>
        <form className="pl-dialog-form" onSubmit={(event) => { event.preventDefault(); void createCampaign.mutateAsync().catch((caught: unknown) => setMessage(caught instanceof Error ? caught.message : 'Unable to create campaign')); }}>
          <p className="pl-muted-text">{selectedIds.length} selected customers will be added to a draft campaign. No calls start until you launch it.</p>
          <label>Campaign name<Input required maxLength={100} value={campaignName} onChange={(event) => setCampaignName(event.target.value)} /></label>
          <label>Language<Select value={campaignLanguage} onChange={(event) => setCampaignLanguage(event.target.value)}>{['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'].map((language) => <option key={language}>{language}</option>)}</Select></label>
          <label>Call purpose<Input required maxLength={2500} value={campaignScript} onChange={(event) => setCampaignScript(event.target.value)} placeholder="Describe the approved purpose of the call." /></label>
          <footer><Button variant="secondary" type="button" onClick={() => setCampaignOpen(false)}>Cancel</Button><Button type="submit" disabled={createCampaign.isPending || selectedIds.length === 0}>Create draft</Button></footer>
        </form>
      </Dialog>

      <CustomerDetailDrawer
        customerId={detailCustomerId}
        onClose={() => setDetailCustomerId(null)}
        onEdit={editCustomer}
        onCall={(customer) => void callCustomer(customer)}
      />
    </InternalLayout>
  );
}
