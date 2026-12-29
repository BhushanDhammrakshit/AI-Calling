import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { formatCallDuration } from '../lib/call-formatters';
import { formatStatus } from '../lib/formatters';
import { Button, DateText, Dialog, EmptyState, Skeleton, StatusBadge, Tabs } from '../components/InternalUi';

type CallType = 'business' | 'test';

interface TenantSummary {
  id: string;
  name: string;
  callCount: number;
  audioTestCallCount: number;
  accountType: string;
}

interface CallPage<T> {
  tenant: { id: string; name: string; slug: string; accountType: string };
  type: CallType;
  page: number;
  pageSize: number;
  total: number;
  calls: T[];
}

interface BusinessCall {
  id: string;
  status: string;
  createdAt: string;
  initiatedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  providerCallId: string | null;
  outcome: string | null;
  outcomeType: string | null;
  outcomeAt: string | null;
  summary: string | null;
  attempt: number;
  customer: { customerName: string; mobileNumber: string };
  campaign: { id: string; name: string } | null;
}

interface AudioTestCall {
  id: string;
  phoneNumber: string;
  position: number;
  status: string;
  providerRequestId: string | null;
  providerCallId: string | null;
  statusDetail: string | null;
  initiatedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  createdAt: string;
  updatedAt: string;
  batch: {
    id: string;
    status: string;
    totalCalls: number;
    createdByUserId: string;
    createdAt: string;
    startedAt: string | null;
    completedAt: string | null;
    apiKey: { name: string; keyPrefix: string } | null;
    audioAsset: { fileName: string } | null;
  };
  events: Array<{ eventType: string; detail: string | null; createdAt: string }>;
}

function isAudioTestCall(call: BusinessCall | AudioTestCall): call is AudioTestCall {
  return 'phoneNumber' in call;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

export default function AdminTenantCallsDialog({
  tenant,
  onClose,
}: {
  tenant: TenantSummary | null;
  onClose: () => void;
}) {
  const [type, setType] = useState<CallType>(tenant?.accountType === 'DEVELOPER_API' ? 'test' : 'business');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['admin-tenant-calls', tenant?.id, type, page],
    queryFn: () => {
      if (!tenant) throw new Error('Select an account to view calls');
      const path = `/admin/tenants/${encodeURIComponent(tenant.id)}/calls?type=${type}&page=${page}`;
      return apiRequest<CallPage<BusinessCall | AudioTestCall>>(path);
    },
    enabled: tenant !== null,
  });
  const total = type === 'business' ? tenant?.callCount ?? 0 : tenant?.audioTestCallCount ?? 0;
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? total) / (query.data?.pageSize ?? 25)));
  const calls = query.data?.calls ?? [];

  function changeType(value: string) {
    if (value !== 'business' && value !== 'test') return;
    setType(value);
    setPage(1);
  }

  return (
    <Dialog
      open={tenant !== null}
      title={tenant ? `${tenant.name} call history` : 'Call history'}
      onClose={onClose}
      className="pl-dialog--admin-calls"
    >
      {tenant && <>
        <p className="pl-admin-call-notice">Individual call records, timestamps, durations, statuses, and provider metadata. Recipient phone numbers are visible to Super Admins.</p>
        <Tabs
          tabs={[
            { value: 'business', label: 'Business calls', count: tenant.callCount },
            { value: 'test', label: 'Test calls', count: tenant.audioTestCallCount },
          ]}
          value={type}
          onChange={changeType}
        />
        {query.isLoading && <div className="pl-settings-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
        {query.error && <div className="pl-error-banner" role="alert"><span>{query.error.message}</span><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
        {query.data && <>
          {calls.length === 0
            ? <EmptyState title="No calls found" description={`This account has no ${type === 'business' ? 'business' : 'test'} calls.`} />
            : <div className="pl-admin-call-table-wrap">
              <table className="pl-admin-call-table">
                <thead><tr>
                  <th>Call time</th>
                  <th>{type === 'business' ? 'Customer' : 'Recipient'}</th>
                  <th>{type === 'business' ? 'Campaign' : 'Batch'}</th>
                  <th>Status</th>
                  <th>Duration</th>
                  <th>More</th>
                </tr></thead>
                <tbody>
                  {calls.map((call) => isAudioTestCall(call)
                    ? <tr key={call.id}>
                      <td><DateText value={call.initiatedAt ?? call.createdAt} /></td>
                      <td><strong>{call.phoneNumber}</strong><small>Call {call.position + 1}</small></td>
                      <td><strong>{call.batch.apiKey?.name ?? 'Manual test'}</strong><small>{call.batch.id}</small></td>
                      <td><StatusBadge value={call.status} /></td>
                      <td>{formatCallDuration(call)}</td>
                      <td><details className="pl-admin-call-details">
                        <summary>View</summary>
                        <dl>
                          <Detail label="Call ID">{call.id}</Detail>
                          <Detail label="Created"><DateText value={call.createdAt} /></Detail>
                          <Detail label="Initiated">{call.initiatedAt ? <DateText value={call.initiatedAt} /> : '—'}</Detail>
                          <Detail label="Answered">{call.answeredAt ? <DateText value={call.answeredAt} /> : '—'}</Detail>
                          <Detail label="Ended">{call.endedAt ? <DateText value={call.endedAt} /> : '—'}</Detail>
                          <Detail label="Last updated"><DateText value={call.updatedAt} /></Detail>
                          <Detail label="Status detail">{call.statusDetail ?? '—'}</Detail>
                          <Detail label="Provider call ID">{call.providerCallId ?? '—'}</Detail>
                          <Detail label="Provider request ID">{call.providerRequestId ?? '—'}</Detail>
                          <Detail label="Batch status">{formatStatus(call.batch.status)}</Detail>
                          <Detail label="Batch created"><DateText value={call.batch.createdAt} /></Detail>
                          <Detail label="Batch creator reference">{call.batch.createdByUserId}</Detail>
                          <Detail label="API key">{call.batch.apiKey?.name ?? '—'}{call.batch.apiKey ? ` (${call.batch.apiKey.keyPrefix})` : ''}</Detail>
                          <Detail label="Audio asset">{call.batch.audioAsset?.fileName ?? '—'}</Detail>
                          <Detail label="Batch start">{call.batch.startedAt ? <DateText value={call.batch.startedAt} /> : '—'}</Detail>
                          <Detail label="Batch completed">{call.batch.completedAt ? <DateText value={call.batch.completedAt} /> : '—'}</Detail>
                          <Detail label="Events">{call.events.length === 0 ? 'No events recorded' : <ul>{call.events.map((event, index) => <li key={`${event.eventType}-${index}`}><DateText value={event.createdAt} /> — <strong>{formatStatus(event.eventType)}</strong>{event.detail ? `: ${event.detail}` : ''}</li>)}</ul>}</Detail>
                        </dl>
                      </details></td>
                    </tr>
                    : <tr key={call.id}>
                      <td><DateText value={call.initiatedAt ?? call.createdAt} /></td>
                      <td><strong>{call.customer.customerName}</strong><small>{call.customer.mobileNumber}</small></td>
                      <td>{call.campaign?.name ?? 'Quick call'}</td>
                      <td><StatusBadge value={call.status} /></td>
                      <td>{formatCallDuration(call)}</td>
                      <td><details className="pl-admin-call-details">
                        <summary>View</summary>
                        <dl>
                          <Detail label="Call ID">{call.id}</Detail>
                          <Detail label="Created"><DateText value={call.createdAt} /></Detail>
                          <Detail label="Initiated">{call.initiatedAt ? <DateText value={call.initiatedAt} /> : '—'}</Detail>
                          <Detail label="Started">{call.startedAt ? <DateText value={call.startedAt} /> : '—'}</Detail>
                          <Detail label="Ended">{call.endedAt ? <DateText value={call.endedAt} /> : '—'}</Detail>
                          <Detail label="Provider call ID">{call.providerCallId ?? '—'}</Detail>
                          <Detail label="Campaign ID">{call.campaign?.id ?? '—'}</Detail>
                          <Detail label="Outcome">{call.outcomeType ?? call.outcome ?? '—'}</Detail>
                          <Detail label="Outcome recorded">{call.outcomeAt ? <DateText value={call.outcomeAt} /> : '—'}</Detail>
                          <Detail label="Attempt">{call.attempt}</Detail>
                          <Detail label="Summary">{call.summary ?? '—'}</Detail>
                        </dl>
                      </details></td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>}
          <footer className="pl-admin-call-pagination">
            <span>{query.data.total.toLocaleString('en-IN')} calls · Page {page} of {pageCount}</span>
            <div>
              <Button variant="secondary" type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
              <Button variant="secondary" type="button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </footer>
        </>}
      </>}
    </Dialog>
  );
}
