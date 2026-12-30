import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailPlus, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getCurrentRole } from '../lib/user-role';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, Dialog, EmptyState, Input, PhoneText, Skeleton, StatusBadge } from '../components/InternalUi';

interface TeamMember {
  id: string;
  name: string;
  email: string;
  mobileNumber: string | null;
  status: string;
  role: { name: string };
  createdAt: string;
}

interface Invitation {
  email: string;
  role: string;
  expiresAt: string;
  inviteUrl: string;
}

function indiaDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(value));
}

export default function TeamPage() {
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [role, setRole] = useState('Business Agent');
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [message, setMessage] = useState('');
  const isOwner = getCurrentRole() === 'business owner';

  const membersQuery = useQuery({
    queryKey: ['team'],
    queryFn: () => apiRequest<TeamMember[]>('/team'),
  });
  const createInvitation = useMutation({
    mutationFn: () => apiRequest<Invitation>('/team/invitations', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), email: email.trim(), mobileNumber: mobileNumber.trim() || undefined, role }),
    }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['team'] });
      setInvitation(result);
      setMessage('Invitation link created. Share it securely; it expires in 24 hours.');
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setInvitation(null);
    try {
      await createInvitation.mutateAsync();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to create invitation');
    }
  }

  async function copyInvitation() {
    if (!invitation) return;
    try {
      await navigator.clipboard.writeText(invitation.inviteUrl);
      setMessage('Invitation link copied. Share it securely; it expires in 24 hours.');
    } catch {
      setMessage('Copy is unavailable in this browser. Select and copy the invitation link below.');
    }
  }

  return (
    <InternalLayout active="team" eyebrow="Workspace" title="Team" description="Manage workspace access and share secure invitations.">
      {isOwner && <div className="pl-team-actions"><p>Invite only the roles currently supported by this workspace: Business Manager and Business Agent.</p><Button type="button" onClick={() => { setInviteOpen(true); setMessage(''); }}><MailPlus size={15} /> Invite teammate</Button></div>}
      {message && !inviteOpen && <div className={`pl-toast-message${message.startsWith('Copy is') ? '' : ''}`} role="status">{message}<button type="button" aria-label="Dismiss message" onClick={() => setMessage('')}>×</button></div>}
      <Card className="pl-team-card">
        <header className="pl-detail-card__header"><span className="pl-settings-icon"><Users size={17} /></span><div><h2>Workspace accounts</h2><p>{membersQuery.data?.length ?? 0} team members</p></div></header>
        {membersQuery.isLoading && <div className="pl-list-skeleton" role="status" aria-label="Loading team members">{[1, 2, 3].map((row) => <Skeleton key={row} />)}</div>}
        {membersQuery.error && <div className="pl-error-banner" role="alert"><span>{membersQuery.error.message}</span><button type="button" onClick={() => void membersQuery.refetch()}>Try again</button></div>}
        {membersQuery.data?.length === 0 && <EmptyState title="No team members found" description="Once teammates accept invitations, they will appear here." />}
        {membersQuery.data && membersQuery.data.length > 0 && <div className="pl-team-list">{membersQuery.data.map((member) => (
          <article className="pl-team-row" key={member.id}>
            <span className="pl-team-avatar" aria-hidden="true">{member.name.trim().slice(0, 1).toUpperCase()}</span>
            <div className="pl-team-identity"><strong>{member.name}</strong><span>{member.email}{member.mobileNumber ? <> · <PhoneText value={member.mobileNumber} masked={getCurrentRole()?.includes('viewer')} /></> : ''}</span></div>
            <div className="pl-team-role"><StatusBadge value={member.role.name} /><StatusBadge value={member.status} /></div>
            <span className="pl-team-created">Joined {indiaDate(member.createdAt)}</span>
          </article>
        ))}</div>}
        <p className="pl-api-note">Last-active time and editable role changes are not included in the current team API. Invitation links are one-time; email delivery is not configured.</p>
      </Card>
      <Card className="pl-team-role-matrix">
        <header className="pl-detail-card__header"><div><h2>Current role access</h2><p>Available roles in this workspace</p></div></header>
        <div className="pl-role-matrix"><div><strong>Business Owner</strong><span>Workspace access · invite teammates · business settings</span></div><div><strong>Business Manager</strong><span>Workspace access · view team accounts</span></div><div><strong>Business Agent</strong><span>Operational access · no team management</span></div></div>
        <p className="pl-api-note">The API role model does not currently include separate Admin, Operator, or Viewer roles.</p>
      </Card>
      <Dialog open={inviteOpen} title="Invite a teammate" onClose={() => setInviteOpen(false)}>
        <form className="pl-team-invite-form" onSubmit={(event) => void submit(event)}>
          <p>Email delivery is not configured. Create a one-time link, then share it through a trusted channel.</p>
          <label>Name<Input maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Email<Input type="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Mobile number <span className="pl-optional-label">Optional</span><Input type="tel" maxLength={32} value={mobileNumber} onChange={(event) => setMobileNumber(event.target.value)} /></label>
          <label>Role<select className="pl-input" value={role} onChange={(event) => setRole(event.target.value)}><option>Business Agent</option><option>Business Manager</option></select></label>
          {invitation && <div className="pl-invitation-link"><label>One-time invitation link · expires {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(invitation.expiresAt))}<Input readOnly value={invitation.inviteUrl} /></label><Button type="button" variant="secondary" onClick={() => void copyInvitation()}>Copy link</Button></div>}
          {message && <p className="pl-settings-message" role="status">{message}</p>}
          {createInvitation.error && <p className="pl-form-error" role="alert">{createInvitation.error.message}</p>}
          <footer className="pl-campaign-wizard__footer"><Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>Close</Button><Button type="submit" disabled={createInvitation.isPending}>{createInvitation.isPending ? 'Creating…' : invitation ? 'Create another link' : 'Create invitation'}</Button></footer>
        </form>
      </Dialog>
    </InternalLayout>
  );
}
