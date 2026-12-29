import { FormEvent, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import AuthLayout from '../components/AuthLayout';
import { getAccountType } from '../lib/session';
import { getCurrentRole } from '../lib/user-role';

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
}

export default function AuthPage() {
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const result = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('accessToken', result.accessToken);
      localStorage.setItem('refreshToken', result.refreshToken);
      const requestedPath = new URLSearchParams(location.search).get('next');
      const destination = requestedPath?.startsWith('/') && !requestedPath.startsWith('//')
        ? requestedPath
        : getCurrentRole(result.accessToken) === 'super admin'
          ? '/admin'
          : getAccountType(result.accessToken) === 'DEVELOPER_API' ? '/api' : '/dashboard';
      window.location.assign(destination);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Login failed');
    } finally {
      setIsSubmitting(false);
    }
  }

  const isDeveloperApiFlow = new URLSearchParams(location.search).get('next') === '/api';
  const registerPath = isDeveloperApiFlow
    ? '/register?accountType=DEVELOPER_API&next=%2Fapi'
    : `/register${location.search}`;

  return (
    <AuthLayout mode="login">
      <div className="auth-card__heading">
        <p>Welcome back</p>
        <h2>Sign in to your workspace</h2>
        <span>Continue to your PromiseLine dashboard.</span>
      </div>
      <form onSubmit={submit} className="auth-form">
        <label>
          Work email <span>*</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
            required
          />
        </label>
        <label>
          Password <span>*</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter your password"
            required
          />
        </label>
        {error && <p role="alert" className="auth-error">{error}</p>}
        <button className="auth-submit" type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
      <p className="auth-switch">
        New to PromiseLine? <Link to={registerPath}>Create an account</Link>
      </p>
    </AuthLayout>
  );
}
