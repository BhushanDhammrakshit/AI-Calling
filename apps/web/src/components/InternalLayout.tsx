import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Command, Moon, Search, Sun, X } from 'lucide-react';
import { workspacePage } from '../workspace-pages';
import { PageHeader } from './InternalUi';
import { isDeveloperApiAccount } from '../lib/session';
import { isSuperAdmin } from '../lib/user-role';

interface InternalLayoutProps {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  providerStatus?: string;
}

const pages = [
  { title: 'Overview', to: '/dashboard' },
  { title: 'Calls', to: '/calls' },
  { title: 'Follow-ups', to: '/operations' },
  { title: 'Customers', to: '/customers' },
  { title: 'Campaigns', to: '/campaigns' },
  { title: 'Reports', to: '/reports' },
  { title: 'Agent', to: '/agent' },
  { title: 'Compliance', to: '/compliance' },
  { title: 'Team', to: '/team' },
  { title: 'Business profile', to: '/profile' },
  { title: 'Test AI', to: '/ai-test' },
  { title: 'Developer API', to: '/api' },
  { title: 'Admin dashboard', to: '/admin' },
];

export default function InternalLayout({
  title: pageTitle,
  description: pageDescription,
  actions,
  children,
  providerStatus,
}: InternalLayoutProps) {
  const location = useLocation();
  const page = workspacePage(location.pathname);
  const title = pageTitle ?? page?.title ?? '';
  const description = pageDescription ?? page?.description;
  const developerOnly = isDeveloperApiAccount();
  const superAdmin = isSuperAdmin();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('promiseLineTheme') === 'dark');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const filteredPages = useMemo(
    () => pages
      .filter((page) => !developerOnly || page.to === '/api')
      .filter((page) => page.to !== '/admin' || superAdmin)
      .filter((page) => page.title.toLowerCase().includes(searchTerm.toLowerCase())),
    [developerOnly, searchTerm, superAdmin],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    localStorage.setItem('promiseLineTheme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <section className="internal-content">
        <div className="pl-topbar">
          <div className="pl-topbar__crumbs"><span>Workspace</span><span aria-hidden="true">/</span><strong>{title}</strong></div>
          <div className="pl-topbar__actions">
            <button className="pl-search-trigger" type="button" onClick={() => setSearchOpen(true)} aria-label="Search pages">
              <Search size={16} /><span>Search</span><kbd><Command size={11} /> K</kbd>
            </button>
            {providerStatus && (
              <span className={`pl-health-chip pl-health-chip--${providerStatus.toLowerCase()}`}>
                <span aria-hidden="true" />Provider {providerStatus.toLowerCase()}
              </span>
            )}
            {!developerOnly && <div className="pl-notifications">
              <button className="pl-icon-button" type="button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((open) => !open)}>
                <span className="pl-notification-dot" aria-hidden="true" />
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
              </button>
              {notificationsOpen && <div className="pl-popover"><strong>You’re all caught up</strong><p>New call and payment updates will appear here.</p></div>}
            </div>}
            <button className="pl-icon-button" type="button" aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setDarkMode((current) => !current)}>
              {darkMode ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <Link className="pl-workspace-chip" to={developerOnly ? '/api' : '/profile'}>
              <span className="pl-workspace-avatar">P</span>
              <span>{developerOnly ? 'Developer workspace' : 'My workspace'}</span>
            </Link>
            {!developerOnly && <Link className="internal-primary-button pl-call-now" to="/customers"><span aria-hidden="true">+</span> Call now</Link>}
          </div>
        </div>
        <div className="pl-breadcrumb-mobile" role="navigation" aria-label="Breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span>{title}</div>
        <PageHeader eyebrow={page?.eyebrow ?? ''} title={title} description={description} actions={actions} />
        {children}
      </section>
      {searchOpen && (
        <div className="pl-overlay" onMouseDown={(event) => event.target === event.currentTarget && setSearchOpen(false)}>
          <section className="pl-command" role="dialog" aria-modal="true" aria-label="Search PromiseLine">
            <div className="pl-command__input"><Search size={18} /><input autoFocus placeholder="Search pages..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} aria-label="Search pages" /><button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={17} /></button></div>
            <p className="pl-command__label">Navigation</p>
            <div className="pl-command__results">
              {filteredPages.map((page) => (
                <Link key={page.to} to={page.to} onClick={() => { setSearchOpen(false); setSearchTerm(''); }} aria-current={location.pathname === page.to ? 'page' : undefined}>
                  {page.title}<span>Open</span>
                </Link>
              ))}
              {filteredPages.length === 0 && <p>No pages match “{searchTerm}”.</p>}
            </div>
            <footer><span><kbd>Esc</kbd> Close</span><span>Search workspace pages</span></footer>
          </section>
        </div>
      )}
    </>
  );
}
