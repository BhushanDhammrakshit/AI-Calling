import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Eye, Phone, Users } from 'lucide-react';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, DateText, EmptyState, Skeleton, StatCard, StatusBadge } from '../components/InternalUi';
import { apiRequest } from '../lib/api';
import { formatStatus } from '../lib/formatters';
import AdminTenantCallsDialog from './AdminTenantCallsDialog';

interface AdminOverview {
  summary: {
    tenantCount: number;
    userCount: number;
    activeUserCount: number;
    callCount: number;
    callDurationSeconds: number;
    audioTestCallCount: number;
    audioTestDurationSeconds: number;
  };
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    accountType: string;
    status: string;
    createdAt: string;
    userCount: number;
    activeUserCount: number;
    callCount: number;
    callDurationSeconds: number;
    audioTestCallCount: number;
    audioTestDurationSeconds: number;
  }>;
  users: Array<{
    id: string;
    name: string;
    email: string;
    status: string;
    createdAt: string;
    role: { name: string };
    tenant: { id: string; name: string };
    audioTestCallCount: number;
    audioTestDurationSeconds: number;
    lastAudioTestCallAt: string | null;
  }>;
}

function formatMinutes(seconds: number): string {
  return `${Math.round(seconds / 60).toLocaleString('en-IN')} min`;
}

export default function AdminPage() {
  const [selectedTenant, setSelectedTenant] = useState<AdminOverview['tenants'][number] | null>(null);
  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiRequest<AdminOverview>('/admin/overview'),
  });
  const overview = overviewQuery.data;

  return (
    <InternalLayout active="admin" eyebrow="Platform" title="Admin dashboard" description="Review users and call activity across all accounts.">
      <div className="pl-api-callout">
        <Building2 size={17} />
        <p><strong>Call attribution:</strong> Campaign calls are not linked to individual users. Audio test calls are attributed to the user who created the test batch.</p>
      </div>
      {overviewQuery.isLoading && <div className="pl-settings-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {overviewQuery.error && <div className="pl-error-banner" role="alert"><span>{overviewQuery.error.message}</span><button type="button" onClick={() => void overviewQuery.refetch()}>Try again</button></div>}
      {overview && <>
        <div className="pl-kpi-strip pl-admin-kpis">
          <StatCard label="Accounts" value={overview.summary.tenantCount.toLocaleString('en-IN')} icon={<Building2 size={16} />} />
          <StatCard label="Users" value={overview.summary.userCount.toLocaleString('en-IN')} caption={`${overview.summary.activeUserCount.toLocaleString('en-IN')} active`} icon={<Users size={16} />} />
          <StatCard label="Business calls" value={overview.summary.callCount.toLocaleString('en-IN')} caption={formatMinutes(overview.summary.callDurationSeconds)} icon={<Phone size={16} />} />
          <StatCard label="Audio test calls" value={overview.summary.audioTestCallCount.toLocaleString('en-IN')} caption={formatMinutes(overview.summary.audioTestDurationSeconds)} icon={<Phone size={16} />} />
        </div>

        <Card className="pl-team-card pl-admin-card">
          <header className="pl-detail-card__header"><div><h2>Accounts</h2><p>Call and test usage totals for each tenant</p></div></header>
          {overview.tenants.length === 0 ? <EmptyState title="No business accounts" description="Accounts will appear here after registration." /> : (
            <div className="pl-report-campaign-table">
              <table>
                <thead><tr><th>Business</th><th>Type</th><th>Status</th><th>Users</th><th>Business calls</th><th>Call minutes</th><th>Test calls</th><th>Test minutes</th><th>Details</th></tr></thead>
                <tbody>{overview.tenants.map((tenant) => (
                  <tr key={tenant.id}>
                    <td><strong>{tenant.name}</strong><small>{tenant.slug}</small></td>
                    <td>{formatStatus(tenant.accountType)}</td>
                    <td><StatusBadge value={tenant.status} /></td>
                    <td>{tenant.activeUserCount} / {tenant.userCount} active</td>
                    <td>{tenant.callCount.toLocaleString('en-IN')}</td>
                    <td>{formatMinutes(tenant.callDurationSeconds)}</td>
                    <td>{tenant.audioTestCallCount.toLocaleString('en-IN')}</td>
                    <td>{formatMinutes(tenant.audioTestDurationSeconds)}</td>
                    <td><Button variant="secondary" type="button" className="pl-admin-view-calls" onClick={() => setSelectedTenant(tenant)}><Eye size={13} /> View calls</Button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="pl-team-card pl-admin-card">
          <header className="pl-detail-card__header"><div><h2>User accounts</h2><p>{overview.users.length.toLocaleString('en-IN')} non-deleted accounts with per-person audio test usage</p></div></header>
          {overview.users.length === 0 ? <EmptyState title="No users found" description="Registered users will appear here." /> : (
            <div className="pl-report-campaign-table">
              <table>
                <thead><tr><th>User</th><th>Business</th><th>Role</th><th>Status</th><th>Business calls</th><th>Test calls</th><th>Test minutes</th><th>Last test call</th><th>Joined</th></tr></thead>
                <tbody>{overview.users.map((user) => (
                  <tr key={user.id}>
                    <td><strong>{user.name}</strong><small>{user.email}</small></td>
                    <td>{user.tenant.name}</td>
                    <td>{user.role.name}</td>
                    <td><StatusBadge value={user.status} /></td>
                    <td title="Campaign calls are not attributed to individual users">Not tracked</td>
                    <td>{user.audioTestCallCount.toLocaleString('en-IN')}</td>
                    <td>{formatMinutes(user.audioTestDurationSeconds)}</td>
                    <td>{user.lastAudioTestCallAt ? <DateText value={user.lastAudioTestCallAt} /> : '—'}</td>
                    <td><DateText value={user.createdAt} dateOnly /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Card>
      </>}
      {selectedTenant && <AdminTenantCallsDialog tenant={selectedTenant} onClose={() => setSelectedTenant(null)} />}
    </InternalLayout>
  );
}
