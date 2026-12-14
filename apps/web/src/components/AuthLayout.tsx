import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, ShieldCheck, Sparkles } from 'lucide-react';

interface AuthLayoutProps {
  children: ReactNode;
  mode: 'login' | 'register';
}

function AuthLogo() {
  return (
    <span className="auth-logo">
      <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="auth-promise-gradient" x1="4" y1="36" x2="36" y2="4">
            <stop stopColor="#8b5cf6" />
            <stop offset=".52" stopColor="#ec4899" />
            <stop offset="1" stopColor="#fb923c" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#auth-promise-gradient)" />
        <path d="M12 22.5h4l2.5-8 3.2 11 2.3-7H28" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>PromiseLine</span>
    </span>
  );
}

export default function AuthLayout({ children, mode }: AuthLayoutProps) {
  return (
    <main className="auth-page">
      <div className="auth-page__mesh auth-page__mesh--one" aria-hidden="true" />
      <div className="auth-page__mesh auth-page__mesh--two" aria-hidden="true" />

      <header className="auth-header">
        <Link to="/" aria-label="PromiseLine home"><AuthLogo /></Link>
        <Link className="auth-back-link" to="/">
          <ArrowLeft size={15} /> Back to home
        </Link>
      </header>

      <div className={`auth-shell ${mode === 'register' ? 'auth-shell--register' : ''}`}>
        <section className="auth-showcase" aria-label="PromiseLine features">
          <div className="auth-showcase__eyebrow">
            <Sparkles size={14} /> AI voice conversations, made human
          </div>
          <h1>
            Every payment reminder deserves a <span>human conversation.</span>
          </h1>
          <p>
            Give your team a calm, multilingual AI voice agent that understands intent and captures the next step automatically.
          </p>
          <div className="auth-showcase__points">
            <span><Check size={15} /> Consent-based calling</span>
            <span><Check size={15} /> 8 Indian languages</span>
            <span><Check size={15} /> Automatic outcome capture</span>
          </div>
          <div className="auth-showcase__trust">
            <ShieldCheck size={18} />
            <div>
              <strong>Built for respectful outreach</strong>
              <span>Clear purpose, opt-out handling, and privacy-minded workflows.</span>
            </div>
          </div>
        </section>

        <section className="auth-card">
          {children}
        </section>
      </div>
    </main>
  );
}
