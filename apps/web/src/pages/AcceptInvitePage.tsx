import { FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../lib/api';

interface TokenResponse {
  accessToken: string;
  refreshToken: string;
}

export default function AcceptInvitePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const result = await apiRequest<TokenResponse>('/auth/accept-invitation', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      localStorage.setItem('accessToken', result.accessToken);
      localStorage.setItem('refreshToken', result.refreshToken);
      navigate('/dashboard', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to accept invitation');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
        <h1 className="text-2xl font-bold text-slate-900">Join the workspace</h1>
        <p className="mt-1 text-sm text-slate-500">Choose a password to activate your team account.</p>
        {!token && <p role="alert" className="mt-4 text-sm text-red-700">This invitation link is missing its token.</p>}
        <label className="mt-6 block text-sm font-medium text-slate-700">Password
          <input className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2" type="password" minLength={8} maxLength={128} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button className="mt-6 w-full rounded-lg bg-brand-600 px-4 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-60" type="submit" disabled={!token || isSubmitting}>
          {isSubmitting ? 'Joining...' : 'Accept invitation'}
        </button>
        <p className="mt-4 text-center text-sm text-slate-600"><Link className="font-semibold text-brand-700 hover:underline" to="/login">Back to sign in</Link></p>
      </form>
    </main>
  );
}
