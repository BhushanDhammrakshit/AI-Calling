import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, ShieldCheck, Sparkles } from 'lucide-react';
import BrandLogo from './BrandLogo';

interface AuthLayoutProps {
  children: ReactNode;
  mode: 'login' | 'register';
}

export default function AuthLayout({ children, mode }: AuthLayoutProps) {
  return (
    <main className="auth-page">
      <header className="auth-header">
        <Link to="/" aria-label="PromiseLine home"><BrandLogo /></Link>
        <Link to="/">Back to home</Link>
      </header>
      <section className={mode === 'register' ? 'auth-card auth-card--register' : 'auth-card'}>
        {children}
      </section>
    </main>
  );
}
