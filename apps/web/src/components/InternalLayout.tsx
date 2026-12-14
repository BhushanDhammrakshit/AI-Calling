import { ReactNode } from 'react';
import AppSidebar, { AppPage } from './AppSidebar';

interface InternalLayoutProps {
  active: AppPage;
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export default function InternalLayout({
  active,
  eyebrow,
  title,
  description,
  actions,
  children,
}: InternalLayoutProps) {
  return (
    <main className="internal-shell">
      <AppSidebar active={active} />
      <section className="internal-content">
        <header className="internal-page-header">
          <div>
            <p className="internal-eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {description && <p className="internal-description">{description}</p>}
          </div>
          {actions && <div className="internal-header-actions">{actions}</div>}
        </header>
        {children}
      </section>
    </main>
  );
}
