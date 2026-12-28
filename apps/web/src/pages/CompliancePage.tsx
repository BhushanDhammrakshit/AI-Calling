import { FormEvent, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck } from 'lucide-react';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, EmptyState, Input, PhoneText, Select, Skeleton, StatusBadge, Tabs } from '../components/InternalUi';
import { apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/formatters';
import { apiGapPreviewEnabled, auditEventPreview, defaultComplianceSettingsPreview } from '../lib/api-gap-preview';
import type { ComplianceSettingsPreview } from '../lib/api-gap-preview';
import { isViewer } from '../lib/user-role';

interface ConsentCustomer {
  id: string;
  customerName: string;
  mobileNumber: string;
  consentStatus: string | null;
  consentSource: string | null;
  consentRecordedAt: string | null;
  optedOutAt: string | null;
}

interface CustomerPage {
  items: ConsentCustomer[];
  total: number;
  page: number;
  pageSize: number;
}

export default function CompliancePage() {
  const restricted = isViewer();
  const [view, setView] = useState('consent');
  const [search, setSearch] = useState('');
  const [previewSettings, setPreviewSettings] = useState<ComplianceSettingsPreview>(defaultComplianceSettingsPreview);
  const [previewMessage, setPreviewMessage] = useState('');
  const query = useQuery({
    queryKey: ['compliance-customers'],
    queryFn: () => apiRequest<CustomerPage>('/customers?page=1&pageSize=100'),
  });
  const rows = useMemo(() => (query.data?.items ?? []).filter((customer) => {
    const optedOut = Boolean(customer.optedOutAt);
    return view === 'opt-outs' ? optedOut : !optedOut
      && `${customer.customerName} ${customer.mobileNumber}`.toLowerCase().includes(search.toLowerCase());
  }), [query.data, view, search]);
  const optedOutCount = query.data?.items.filter((customer) => Boolean(customer.optedOutAt)).length ?? 0;
  const consentedCount = query.data?.items.filter((customer) => customer.consentStatus === 'CONSENTED' && !customer.optedOutAt).length ?? 0;

  function savePreviewSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPreviewMessage('Preview rules updated in this session only. No compliance settings were saved to the workspace API.');
  }

  return (
    <InternalLayout active="compliance" eyebrow="Configure" title="Compliance" description="Review consent and opt-out status recorded on customer profiles.">
      <div className="pl-api-callout"><ShieldCheck size={17} /><p><strong>Review the current records carefully.</strong> Consent history, calling-window rules, recording controls, retention settings, and an audit log are not exposed by the current API.</p></div>
      {query.isLoading && <div className="pl-settings-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {query.error && <div className="pl-error-banner" role="alert"><span>{query.error.message}</span><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
      {query.data && <>
        <div className="pl-kpi-strip pl-compliance-kpis">
          <article className="metric-card"><div className="metric-card__heading"><p>Records loaded</p></div><strong className="metric-card__value">{query.data.items.length}</strong><small>of {query.data.total} customer profiles</small></article>
          <article className="metric-card"><div className="metric-card__heading"><p>Consented</p></div><strong className="metric-card__value">{consentedCount}</strong><small>on this page, not opted out</small></article>
          <article className="metric-card"><div className="metric-card__heading"><p>Opted out</p></div><strong className="metric-card__value">{optedOutCount}</strong><small>on this page</small></article>
        </div>
        <Card className="pl-compliance-panel">
          <div className="pl-compliance-toolbar">
            <Tabs tabs={[{ value: 'consent', label: 'Consent records' }, { value: 'opt-outs', label: 'Do-not-call', count: optedOutCount }]} value={view} onChange={setView} />
            {view === 'consent' && <label className="pl-search-field"><Search size={15} /><Input aria-label="Search consent records" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or phone" /></label>}
          </div>
          {rows.length === 0 ? <EmptyState title={view === 'opt-outs' ? 'No opted-out customers on this page' : 'No consent records match'} description={view === 'opt-outs' ? 'Opt-outs recorded in the loaded customer profiles appear here.' : 'Try another search, or check that this workspace has customer records.'} /> :
            <div className="pl-compliance-table-wrap"><table className="pl-compliance-table"><thead><tr><th>Customer</th>{view === 'consent' && <><th>Consent</th><th>Source</th><th>Recorded</th></>}<th>{view === 'opt-outs' ? 'Opted out' : 'Do-not-call'}</th></tr></thead><tbody>{rows.map((customer) => <tr key={customer.id}>
              <td><strong>{customer.customerName}</strong><small><PhoneText value={customer.mobileNumber} masked={restricted} /></small></td>
              {view === 'consent' && <><td><StatusBadge value={customer.consentStatus ?? 'UNVERIFIED'} /></td><td>{customer.consentSource ?? 'Not recorded'}</td><td>{customer.consentRecordedAt ? formatDateTime(customer.consentRecordedAt) : '—'}</td></>}
              <td>{customer.optedOutAt ? <><StatusBadge value="OPTED_OUT" /><small>{formatDateTime(customer.optedOutAt)}</small></> : <StatusBadge value="NOT_OPTED_OUT" />}</td>
            </tr>)}</tbody></table></div>}
          <p className="pl-api-note">This is the first {query.data.pageSize} customer profiles returned by the API. Full consent history and pagination are not available here.</p>
        </Card>
        {apiGapPreviewEnabled && <div className="pl-api-callout"><ShieldCheck size={17} /><p><strong>Development preview data is enabled.</strong> The audit examples below are synthetic and are not tenant records or persisted.</p></div>}
        <div className="pl-settings-grid pl-compliance-unavailable">
          <Card className="pl-settings-card">
            <header className="pl-detail-card__header"><div><h2>Calling rules</h2><p>{apiGapPreviewEnabled ? 'Synthetic values for interface preview only.' : 'Unavailable until a compliance settings API is added.'}</p></div></header>
            {apiGapPreviewEnabled ? (
              <form className="pl-settings-preview" onSubmit={savePreviewSettings}>
                <div className="pl-settings-fields">
                  <label>Calling starts<Input type="time" value={previewSettings.callingStart} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, callingStart: event.target.value }))} /></label>
                  <label>Calling ends<Input type="time" value={previewSettings.callingEnd} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, callingEnd: event.target.value }))} /></label>
                  <label>Data retention<Select value={String(previewSettings.retentionDays)} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, retentionDays: Number(event.target.value) }))}><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">365 days</option></Select></label>
                </div>
                <label className="pl-compliance-recording"><Input type="checkbox" checked={previewSettings.recordingEnabled} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, recordingEnabled: event.target.checked }))} /> Enable call recording (preview)</label>
                {previewMessage && <p role="status" className="pl-settings-message">{previewMessage}</p>}
                <Button type="submit">Save preview rules</Button>
              </form>
            ) : <ul className="pl-settings-unavailable"><li>Calling window and workspace timezone</li><li>Call recording toggle</li><li>Data retention period</li></ul>}
          </Card>
          <Card className="pl-settings-card"><header className="pl-detail-card__header"><div><h2>Audit log</h2><p>Changes and actor details are not provided by the current API.</p></div></header>
            {apiGapPreviewEnabled ? <ol className="pl-audit-preview">{auditEventPreview.map((event) => <li key={event.id}><div><strong>{event.action}</strong><span>{event.target}</span><small>{event.actor}</small></div><time>{formatDateTime(event.occurredAt)}</time></li>)}</ol> : <EmptyState title="No audit events available" description="A tenant-scoped audit-log endpoint is required to show who changed consent or workspace controls." />}
          </Card>
        </div>
      </>}
    </InternalLayout>
  );
}
