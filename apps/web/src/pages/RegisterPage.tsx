import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

interface RegisterResponse {
  accessToken: string;
  refreshToken: string;
}

const languages = [
  'Hindi',
  'Marathi',
  'English',
  'Gujarati',
  'Tamil',
  'Telugu',
  'Kannada',
  'Bengali',
];

export default function RegisterPage() {
  const [form, setForm] = useState({
    businessName: '',
    ownerName: '',
    email: '',
    password: '',
    mobileNumber: '',
    businessType: '',
    country: 'India',
    preferredLanguage: 'English',
  });
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const result = await apiRequest<RegisterResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      localStorage.setItem('accessToken', result.accessToken);
      localStorage.setItem('refreshToken', result.refreshToken);
      window.location.assign('/dashboard');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Registration failed');
    } finally {
      setIsSubmitting(false);
    }
  }

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-xl rounded-2xl bg-white p-8 shadow-2xl">
        <h1 className="text-2xl font-bold text-slate-900">Create your account</h1>
        <p className="mt-1 text-sm text-slate-500">Set up your PromiseLine business workspace</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Business name <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              maxLength={200}
              required
              value={form.businessName}
              onChange={(event) => updateField('businessName', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Your name <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              maxLength={100}
              required
              value={form.ownerName}
              onChange={(event) => updateField('ownerName', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Work email <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              type="email"
              maxLength={254}
              required
              value={form.email}
              onChange={(event) => updateField('email', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Password <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              required
              value={form.password}
              onChange={(event) => updateField('password', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Mobile number <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              type="tel"
              maxLength={32}
              required
              value={form.mobileNumber}
              onChange={(event) => updateField('mobileNumber', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Business type <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              maxLength={100}
              required
              value={form.businessType}
              onChange={(event) => updateField('businessType', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Country <span className="text-red-600">*</span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
              maxLength={100}
              required
              value={form.country}
              onChange={(event) => updateField('country', event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Preferred language <span className="text-red-600">*</span>
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              value={form.preferredLanguage}
              onChange={(event) => updateField('preferredLanguage', event.target.value)}
            >
              {languages.map((language) => <option key={language}>{language}</option>)}
            </select>
          </label>
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          className="mt-6 w-full rounded-lg bg-brand-600 px-4 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Creating account...' : 'Create account'}
        </button>
        <p className="mt-4 text-center text-sm text-slate-600">
          Already have an account? <Link className="font-semibold text-brand-700 hover:underline" to="/login">Sign in</Link>
        </p>
      </form>
    </main>
  );
}
