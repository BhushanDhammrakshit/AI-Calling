import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import InternalLayout from '../components/InternalLayout';
import { StatusPill, statusTone } from '../components/InternalUi';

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

export default function TeamPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [role, setRole] = useState('Business Agent');
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [message, setMessage] = useState('');

  const membersQuery = useQuery({
    queryKey: ['team'],
    queryFn: () => apiRequest<TeamMember[]>('/team'),
  });
  const createInvitation = useMutation({
    mutationFn: () => apiRequest<Invitation>('/team/invitations', {
      method: 'POST',
      body: JSON.stringify({ name, email, mobileNumber: mobileNumber || undefined, role }),
    }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['team'] });
      setInvitation(result);
      setEmail('');
      setName('');
      setMobileNumber('');
      setMessage('Invitation link created. Share it securely; it expires in 24 hours.');
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInvitation(null);
    setMessage('');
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
    <InternalLayout active="team" eyebrow="Workspace" title="Team">
        {message && <p role="status" className={`mt-4 text-sm ${invitation ? 'text-emerald-700' : 'text-red-700'}`}>{message}</p>}
        <form onSubmit={submit} className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Invite a teammate</h2>
          <p className="mt-1 text-sm text-slate-500">Email delivery is not configured; create a one-time link and share it through a trusted channel.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium text-slate-700">Name
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="text-sm font-medium text-slate-700">Email
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="text-sm font-medium text-slate-700">Mobile number
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="tel" maxLength={32} value={mobileNumber} onChange={(event) => setMobileNumber(event.target.value)} />
            </label>
            <label className="text-sm font-medium text-slate-700">Role
              <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" value={role} onChange={(event) => setRole(event.target.value)}>
                <option>Business Agent</option><option>Business Manager</option>
              </select>
            </label>
          </div>
          {invitation && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <label className="block text-xs font-medium text-emerald-900">One-time invitation link · expires {new Date(invitation.expiresAt).toLocaleString()}
                <input className="mt-1 w-full rounded border border-emerald-300 bg-white px-2 py-2 text-xs text-slate-700" readOnly value={invitation.inviteUrl} />
              </label>
              <button className="mt-2 text-sm font-semibold text-emerald-800 hover:underline" type="button" onClick={() => void copyInvitation()}>Copy link</button>
            </div>
          )}
          <button className="internal-primary-button mt-4 disabled:opacity-60" type="submit" disabled={createInvitation.isPending}>
            {createInvitation.isPending ? 'Creating...' : 'Create invitation'}
          </button>
        </form>

        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Workspace accounts</h2>
          {membersQuery.isLoading && <p className="mt-4 text-sm text-slate-500">Loading team...</p>}
          {membersQuery.error && <p role="alert" className="mt-4 text-sm text-red-700">{membersQuery.error.message}</p>}
          <div className="mt-4 divide-y divide-slate-100">
            {(membersQuery.data ?? []).map((member) => (
              <article key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div><p className="font-medium text-slate-900">{member.name}</p><p className="text-sm text-slate-500">{member.email}{member.mobileNumber ? ` · ${member.mobileNumber}` : ''}</p></div>
                <div className="flex flex-wrap gap-2"><StatusPill tone={statusTone(member.role.name)}>{member.role.name}</StatusPill><StatusPill tone={statusTone(member.status)}>{member.status}</StatusPill></div>
              </article>
            ))}
          </div>
        </section>
    </InternalLayout>
  );
}
