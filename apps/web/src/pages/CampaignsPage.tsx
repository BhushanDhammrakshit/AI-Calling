import { useConfirmation, campaignConfirmation } from '../components/Confirmation';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Clock3, Plus, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { apiGapPreviewEnabled } from '../lib/api-gap-preview';
import { isViewer } from '../lib/user-role';
import InternalLayout from '../components/InternalLayout';
import { Button, Dialog, EmptyState, Input, Select, Skeleton, StatCard, StatusBadge } from '../components/InternalUi';

interface EligibleCustomer {
  id: string;
  customerName: string;
  mobileNumber: string;
  preferredLanguage: string | null;
  consentStatus: string | null;
  consentRecordedAt: string | null;
  optedOutAt: string | null;
}

interface CustomerPage {
  items: EligibleCustomer[];
  total: number;
  page: number;
  pageSize: number;
}

interface Campaign {
  id: string;
  name: string;
  script: string;
  status: string;
  language: string;
  createdAt: string;
  _count: { calls: number };
}

const languages = ['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'];

export default function CampaignsPage() {
  const confirmAction = useConfirmation();
  const queryClient = useQueryClient();
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [script, setScript] = useState('');
  const [language, setLanguage] = useState('Hindi');
  const [scheduleDate, setScheduleDate] = useState('');
  const [callingStart, setCallingStart] = useState('09:00');
  const [callingEnd, setCallingEnd] = useState('18:00');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerPage, setCustomerPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const canManage = !isViewer();
  const campaignsQuery = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => apiRequest<Campaign[]>('/campaigns'),
  });
  const customersQuery = useQuery({
    queryKey: ['campaign-eligible-customers', customerPage, customerSearch],
    queryFn: () => apiRequest<CustomerPage>(`/customers?page=${customerPage}&pageSize=100&search=${encodeURIComponent(customerSearch)}`),
  });

  const createCampaign = useMutation({
    mutationFn: () => apiRequest<{ id: string; recipientCount: number }>('/campaigns', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), script: script.trim(), language, customerIds: selectedIds }),
    }),
    onSuccess: async (campaign) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['calls'] }),
      ]);
      setWizardOpen(false);
      setStep(0);
      setName('');
      setScript('');
      setSelectedIds([]);
      setMessage(`Draft saved with ${campaign.recipientCount} recipients. Review it before starting calls.${apiGapPreviewEnabled && scheduleDate ? ' The schedule shown in preview was not saved.' : ''}`);
    },
  });
  const startCampaign = useMutation({
    mutationFn: (id: string) => apiRequest<{ queuedCalls: number }>(`/campaigns/${encodeURIComponent(id)}/start`, { method: 'POST' }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['calls'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      ]);
      setMessage(`${result.queuedCalls} calls queued. View progress in Calls.`);
    },
  });

  const eligibleCustomers = useMemo(() => (customersQuery.data?.items ?? []).filter(
    (customer) => customer.consentStatus === 'CONSENTED' && customer.consentRecordedAt && !customer.optedOutAt,
  ), [customersQuery.data]);
  const campaigns = useMemo(() => (campaignsQuery.data ?? []).filter(
    (campaign) => !campaign.name.toLowerCase().startsWith('direct call'),
  ), [campaignsQuery.data]);

  async function start(campaign: Campaign) {
    if (!(await confirmAction(campaignConfirmation(campaign.name, campaign._count.calls)))) return;
    setMessage('');
    try {
      await startCampaign.mutateAsync(campaign.id);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to start campaign');
    }
  }

  function nextStep() {
    setFormError('');
    if (step === 0 && (!name.trim() || selectedIds.length === 0)) {
      setFormError('Add a campaign name and select at least one eligible customer.');
      return;
    }
    if (step === 1 && !script.trim()) {
      setFormError('Add the approved purpose for this call.');
      return;
    }
    setStep((current) => Math.min(3, current + 1));
  }

  return (
    <InternalLayout
      actions={canManage ? <Button type="button" onClick={() => { setWizardOpen(true); setFormError(''); setCustomerPage(1); }}><Plus size={15} /> Create campaign</Button> : undefined}
    >
      {message && <div className={`pl-toast-message${message.startsWith('Unable') ? ' pl-toast-message--error' : ''}`} role="status">{message}<button type="button" aria-label="Dismiss message" onClick={() => setMessage('')}>×</button></div>}
      <div className="pl-kpi-strip pl-campaign-kpis">
        <StatCard loading={campaignsQuery.isLoading} label="Active campaigns" value={campaigns.filter((campaign) => campaign.status === 'RUNNING').length} />
        <StatCard loading={campaignsQuery.isLoading} label="Recipients" value={campaigns.reduce((count, campaign) => count + campaign._count.calls, 0)} />
        <StatCard loading={campaignsQuery.isLoading} label="Draft campaigns" value={campaigns.filter((campaign) => campaign.status === 'DRAFT').length} />
      </div>

      <section className="pl-campaign-list">
        <header className="pl-panel__header"><div><h2>Campaign history</h2><p>Direct quick calls are listed in Calls, not here.</p></div></header>
        {campaignsQuery.isLoading && <div className="pl-list-skeleton" role="status" aria-label="Loading campaigns">{[1, 2, 3].map((item) => <Skeleton key={item} />)}</div>}
        {campaignsQuery.error && <div className="pl-error-banner" role="alert"><span>{campaignsQuery.error.message}</span><button type="button" onClick={() => void campaignsQuery.refetch()}>Try again</button></div>}
        {campaignsQuery.data && campaigns.length === 0 && <EmptyState title="No campaigns yet" description="Start with a consented audience and a short, respectful script." action={canManage ? <Button type="button" onClick={() => { setWizardOpen(true); setCustomerPage(1); }}>Create your first campaign</Button> : undefined} />}
        {campaigns.length > 0 && <div className="pl-campaign-rows">{campaigns.map((campaign) => (
          <article className="pl-campaign-row" key={campaign.id}>
            <div className="pl-campaign-row__identity"><span className="pl-campaign-row__icon"><Users size={17} /></span><div><Link to={`/campaigns/${encodeURIComponent(campaign.id)}`}>{campaign.name}</Link><p>{campaign.language} · {campaign._count.calls} recipients · Created <time>{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(campaign.createdAt))}</time></p></div></div>
            <div className="pl-campaign-row__status"><StatusBadge value={campaign.status} /><span>{campaign._count.calls} recipients</span></div>
            {campaign.status === 'DRAFT' && canManage && <Button type="button" disabled={startCampaign.isPending} onClick={() => void start(campaign)}>{startCampaign.isPending ? 'Starting…' : 'Start calls'}</Button>}
          </article>
        ))}</div>}
      </section>

      <Dialog open={wizardOpen} title="Create a campaign" onClose={() => setWizardOpen(false)}>
        <div className="pl-campaign-wizard">
          <ol className="pl-wizard-steps" aria-label="Campaign setup steps">
            {['Audience', 'Script & language', 'Schedule', 'Review'].map((label, index) => <li className={step === index ? 'is-current' : step > index ? 'is-done' : ''} key={label}><span>{step > index ? <Check size={12} /> : index + 1}</span>{label}</li>)}
          </ol>
          {step === 0 && <div className="pl-wizard-content">
            <label>Campaign name<Input autoFocus required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. December payment reminders" /></label>
            <label className="pl-search-field"><Users size={15} /><Input aria-label="Search eligible customers" placeholder="Find a customer" value={customerSearch} onChange={(event) => { setCustomerSearch(event.target.value); setCustomerPage(1); }} /></label>
            <div className="pl-wizard-audience">
              <div className="pl-wizard-audience__header"><strong>Eligible customers</strong><span>{selectedIds.length} selected · {eligibleCustomers.length} on page · {customersQuery.data?.total ?? 0} matched</span></div>
              {customersQuery.isLoading && <div className="pl-list-skeleton"><Skeleton /><Skeleton /></div>}
              {customersQuery.error && <div role="alert" className="pl-inline-error">{customersQuery.error.message}<button type="button" onClick={() => void customersQuery.refetch()}>Retry</button></div>}
              {customersQuery.data && eligibleCustomers.length === 0 && <EmptyState title="No eligible customers" description="Record consent and its source on customer profiles before creating a campaign." />}
              {eligibleCustomers.map((customer) => <label className="pl-audience-row" key={customer.id}>
                <input type="checkbox" checked={selectedIds.includes(customer.id)} onChange={(event) => setSelectedIds((ids) => event.target.checked ? [...ids, customer.id] : ids.filter((id) => id !== customer.id))} />
                <span><strong>{customer.customerName}</strong><small>{customer.mobileNumber}</small></span>
                <span>{customer.preferredLanguage ?? language}</span>
              </label>)}
              {customersQuery.data && customersQuery.data.total > customersQuery.data.pageSize && <div className="pl-audience-pagination">
                <button type="button" disabled={customerPage <= 1 || customersQuery.isFetching} onClick={() => setCustomerPage((page) => page - 1)}>Previous</button>
                <span>Page {customerPage} of {Math.ceil(customersQuery.data.total / customersQuery.data.pageSize)}</span>
                <button type="button" disabled={customerPage >= Math.ceil(customersQuery.data.total / customersQuery.data.pageSize) || customersQuery.isFetching} onClick={() => setCustomerPage((page) => page + 1)}>Next</button>
              </div>}
            </div>
          </div>}
          {step === 1 && <div className="pl-wizard-content">
            <label>Call language<Select value={language} onChange={(event) => setLanguage(event.target.value)}>{languages.map((item) => <option key={item}>{item}</option>)}</Select></label>
            <label>Call purpose and instructions<textarea required maxLength={2500} value={script} onChange={(event) => setScript(event.target.value)} placeholder="Describe the approved, non-sensitive purpose of the call." /></label>
            <div className="pl-script-preview"><span>Opening preview · {language}</span><p>Hello, this is calling on behalf of your business. I’m reaching out to discuss your pending payment and understand what works for you.</p><small>Example only. Customer and balance variables are added by the calling service.</small></div>
          </div>}
          {step === 2 && <div className="pl-wizard-content">
            {apiGapPreviewEnabled ? (
              <>
                <div className="pl-schedule-preview"><Clock3 size={20} /><div><strong>Schedule preview only</strong><p>The current API saves drafts for manual launch and does not persist the schedule or calling window.</p></div></div>
                <label>Planned date<Input type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} /></label>
                <div className="pl-settings-fields">
                  <label>Calling window starts<Input type="time" value={callingStart} onChange={(event) => setCallingStart(event.target.value)} /></label>
                  <label>Calling window ends<Input type="time" value={callingEnd} onChange={(event) => setCallingEnd(event.target.value)} /></label>
                </div>
                <label>Time zone<Input disabled value="Asia/Kolkata" /></label>
              </>
            ) : (
              <>
                <div className="pl-schedule-preview"><Clock3 size={20} /><div><strong>Calling window and schedule are not available yet</strong><p>The current API only supports manually starting a saved draft. No schedule or calling window will be stored.</p></div></div>
                <label>Time zone<Input disabled value="Asia/Kolkata" /></label>
                <label>Calling window<Input disabled value="Not configured by current API" /></label>
              </>
            )}
            <p className="pl-api-note">The draft will require a manual review and start action after saving. Check local calling rules before launching.</p>
          </div>}
          {step === 3 && <div className="pl-wizard-content">
            <h3>Review campaign</h3>
            <dl className="pl-campaign-review">
              <div><dt>Name</dt><dd>{name}</dd></div>
              <div><dt>Audience</dt><dd>{selectedIds.length} consented customers</dd></div>
              <div><dt>Language</dt><dd>{language}</dd></div>
              <div><dt>Launch behavior</dt><dd>Save as draft · calls start only after confirmation</dd></div>
              {apiGapPreviewEnabled && <div><dt>Schedule preview</dt><dd>{scheduleDate ? `${scheduleDate} · ${callingStart}–${callingEnd} Asia/Kolkata · not saved` : `Manual launch · ${callingStart}–${callingEnd} Asia/Kolkata · not saved`}</dd></div>}
              <div><dt>Volume estimate</dt><dd>{selectedIds.length} recipient calls · call minutes and cost are unavailable</dd></div>
            </dl>
            <div className="pl-script-preview"><span>Opening message</span><p>Hello, this is calling on behalf of your business. I’m reaching out to discuss your pending payment and understand what works for you.</p></div>
          </div>}
          {formError && <p className="pl-form-error" role="alert">{formError}</p>}
          {createCampaign.error && <p className="pl-form-error" role="alert">{createCampaign.error.message}</p>}
          <footer className="pl-campaign-wizard__footer">
            {step > 0 && <Button variant="secondary" type="button" onClick={() => { setFormError(''); setStep((current) => Math.max(0, current - 1)); }}><ArrowLeft size={14} /> Back</Button>}
            {step < 3 ? <Button type="button" onClick={nextStep}>Continue <ArrowRight size={14} /></Button> : <Button type="button" disabled={createCampaign.isPending} onClick={() => void createCampaign.mutateAsync().catch((caught: unknown) => setFormError(caught instanceof Error ? caught.message : 'Unable to save campaign'))}>{createCampaign.isPending ? 'Saving…' : 'Save draft'}</Button>}
          </footer>
        </div>
      </Dialog>
    </InternalLayout>
  );
}
