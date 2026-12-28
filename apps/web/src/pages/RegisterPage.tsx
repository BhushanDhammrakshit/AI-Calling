import { FormEvent, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import AuthLayout from '../components/AuthLayout';
import { getAccountType, type AccountType } from '../lib/session';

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
  const location = useLocation();
  const [accountType, setAccountType] = useState<AccountType>(() => (
    new URLSearchParams(location.search).get('accountType') === 'DEVELOPER_API'
      ? 'DEVELOPER_API'
      : 'BUSINESS'
  ));
  const developerApiSignup = accountType === 'DEVELOPER_API';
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
      const registrationData = {
        businessName: form.businessName,
        ownerName: form.ownerName,
        email: form.email,
        password: form.password,
        accountType,
        ...(developerApiSignup ? {} : {
          mobileNumber: form.mobileNumber,
          businessType: form.businessType,
          country: form.country,
          preferredLanguage: form.preferredLanguage,
        }),
      };
      const result = await apiRequest<RegisterResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(registrationData),
      });
      localStorage.setItem('accessToken', result.accessToken);
      localStorage.setItem('refreshToken', result.refreshToken);
      const requestedPath = new URLSearchParams(location.search).get('next');
      const validRequestedPath = requestedPath?.startsWith('/')
        && !requestedPath.startsWith('//')
        && (developerApiSignup || requestedPath !== '/api')
        ? requestedPath
        : null;
      const destination = validRequestedPath
        ?? (getAccountType(result.accessToken) === 'DEVELOPER_API' ? '/api' : '/dashboard');
      window.location.assign(destination);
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
    <AuthLayout mode="register">
      <div className="auth-card__heading">
        <p>{developerApiSignup ? 'Developer API' : 'Start your workspace'}</p>
        <h2>{developerApiSignup ? 'Create a developer account' : 'Create your PromiseLine account'}</h2>
        <span>
          {developerApiSignup
            ? 'Get an API-only workspace for keys, audio uploads, and call usage.'
            : 'Set up your business workspace in a few steps.'}
        </span>
      </div>
      <form onSubmit={submit} className="auth-form">
        <fieldset className="auth-account-type">
          <legend>Account type <span>*</span></legend>
          <div className="auth-account-type__options">
            <label className={`auth-account-type__option${!developerApiSignup ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="accountType"
                value="BUSINESS"
                checked={!developerApiSignup}
                onChange={() => setAccountType('BUSINESS')}
              />
              <span>
                <strong>Business</strong>
              </span>
            </label>
            <label className={`auth-account-type__option${developerApiSignup ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="accountType"
                value="DEVELOPER_API"
                checked={developerApiSignup}
                onChange={() => setAccountType('DEVELOPER_API')}
              />
              <span>
                <strong>Developer API</strong>
              </span>
            </label>
          </div>
        </fieldset>
        <div className="auth-form__grid">
          <label>
            {developerApiSignup ? 'Workspace name' : 'Business name'} <span>*</span>
            <input
              maxLength={200}
              autoComplete="organization"
              required
              value={form.businessName}
              onChange={(event) => updateField('businessName', event.target.value)}
              placeholder="Your company"
            />
          </label>
          <label>
            Your name <span>*</span>
            <input
              maxLength={100}
              autoComplete="name"
              required
              value={form.ownerName}
              onChange={(event) => updateField('ownerName', event.target.value)}
              placeholder="Full name"
            />
          </label>
          <label>
            Work email <span>*</span>
            <input
              type="email"
              maxLength={254}
              autoComplete="email"
              required
              value={form.email}
              onChange={(event) => updateField('email', event.target.value)}
              placeholder="you@company.com"
            />
          </label>
          <label>
            Password <span>*</span>
            <input
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              required
              value={form.password}
              onChange={(event) => updateField('password', event.target.value)}
              placeholder="8 characters minimum"
            />
          </label>
          {!developerApiSignup && (
            <>
              <label>
                Mobile number <span>*</span>
                <input
                  type="tel"
                  maxLength={32}
                  autoComplete="tel"
                  required
                  value={form.mobileNumber}
                  onChange={(event) => updateField('mobileNumber', event.target.value)}
                  placeholder="+91 98765 43210"
                />
              </label>
              <label>
                Business type <span>*</span>
                <input
                  maxLength={100}
                  required
                  value={form.businessType}
                  onChange={(event) => updateField('businessType', event.target.value)}
                  placeholder="e.g. Fintech"
                />
              </label>
              <label>
                Country <span>*</span>
                <input
                  maxLength={100}
                  autoComplete="country-name"
                  required
                  value={form.country}
                  onChange={(event) => updateField('country', event.target.value)}
                />
              </label>
              <label>
                Preferred language <span>*</span>
                <select
                  value={form.preferredLanguage}
                  onChange={(event) => updateField('preferredLanguage', event.target.value)}
                >
                  {languages.map((language) => <option key={language}>{language}</option>)}
                </select>
              </label>
            </>
          )}
        </div>
        {error && <p role="alert" className="auth-error">{error}</p>}
        <button
          className="auth-submit"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>
      <p className="auth-switch">
        Already have an account? <Link to={`/login${location.search}`}>Sign in</Link>
      </p>
    </AuthLayout>
  );
}
