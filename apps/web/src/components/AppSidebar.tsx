import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Menu,
  X,
  Bot,
  BriefcaseBusiness,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileBarChart,
  Headset,
  LayoutDashboard,
  LogOut,
  Phone,
  Settings2,
  ShieldCheck,
  Users,
  WalletCards,
  Code2,
} from 'lucide-react';
import { preloadPage } from '../route-modules';
import BrandLogo from './BrandLogo';
import { isDeveloperApiAccount } from '../lib/session';
import { isSuperAdmin } from '../lib/user-role';

export type AppPage =
  | 'dashboard'
  | 'customers'
  | 'campaigns'
  | 'calls'
  | 'operations'
  | 'ai-test'
  | 'team'
  | 'profile'
  | 'agent'
  | 'compliance'
  | 'reports'
  | 'audio-test'
  | 'developer-api'
  | 'admin';

interface AppSidebarProps {
  active: AppPage;
}

function preloadLink(event: React.SyntheticEvent<HTMLAnchorElement>) {
  preloadPage(event.currentTarget.pathname);
}

const preloadEvents = {
  onMouseEnter: preloadLink,
  onFocus: preloadLink,
  onTouchStart: preloadLink,
};

const navigation = [
  {
    label: 'Operate',
    items: [
      { page: 'dashboard' as const, label: 'Overview', to: '/dashboard', icon: LayoutDashboard },
      { page: 'calls' as const, label: 'Calls', to: '/calls', icon: Phone },
      { page: 'operations' as const, label: 'Follow-ups', to: '/operations', icon: Activity },
    ],
  },
  {
    label: 'Manage',
    items: [
      { page: 'customers' as const, label: 'Customers', to: '/customers', icon: Users },
      { page: 'campaigns' as const, label: 'Campaigns', to: '/campaigns', icon: Headset },
      { page: 'reports' as const, label: 'Reports', to: '/reports', icon: FileBarChart },
    ],
  },
  {
    label: 'Configure',
    items: [
      { page: 'agent' as const, label: 'Agent', to: '/agent', icon: Bot },
      { page: 'compliance' as const, label: 'Compliance', to: '/compliance', icon: ShieldCheck },
      { page: 'team' as const, label: 'Team', to: '/team', icon: Users },
      { page: 'profile' as const, label: 'Business profile', to: '/profile', icon: Building2 },
      { page: 'developer-api' as const, label: 'Developer API', to: '/api', icon: Code2 },
    ],
  },
];

const developerNavigation = [
  {
    label: 'Developer',
    items: [
      { page: 'developer-api' as const, label: 'Developer API', to: '/api', icon: Code2 },
    ],
  },
];

const adminNavigation = [
  {
    label: 'Platform',
    items: [
      { page: 'admin' as const, label: 'Admin dashboard', to: '/admin', icon: BriefcaseBusiness },
    ],
  },
];

export default function AppSidebar({ active }: AppSidebarProps) {
  const navigate = useNavigate();
  const developerOnly = isDeveloperApiAccount();
  const sidebarNavigation = developerOnly
    ? developerNavigation
    : isSuperAdmin()
      ? [...navigation, ...adminNavigation]
      : navigation;
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === 'true');

  function toggleCollapsed() {
    setCollapsed((current) => {
      localStorage.setItem('sidebarCollapsed', String(!current));
      return !current;
    });
  }

  function logout() {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    navigate('/', { replace: true });
  }

  return (
    <aside data-open={open} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        setOpen(false);
        event.currentTarget.querySelector<HTMLButtonElement>('.mobile-toggle')?.focus();
      }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} className={`app-sidebar${collapsed ? ' app-sidebar--collapsed' : ''}`}>
      <Link
        className="app-sidebar__brand-link"
        to={developerOnly ? '/api' : '/dashboard'}
        aria-label={developerOnly ? 'Developer API workspace' : 'PromiseLine overview'}
      >
        <BrandLogo inverse />
      </Link>
      <button
        className="app-sidebar__collapse"
        type="button"
        onClick={toggleCollapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
      </button>
      <button className="mobile-toggle" aria-expanded={open} aria-controls="workspace-nav" onClick={() => setOpen(!open)} type="button">
        {open ? <X size={18} /> : <Menu size={18} />} {open ? 'Close' : 'Menu'}
      </button>
      <nav id="workspace-nav" onClick={event => {
        if ((event.target as Element).closest('a')) setOpen(false);
      }} className="app-sidebar__nav" aria-label="Primary navigation">
        {sidebarNavigation.map((group) => (
          <div className="app-sidebar__group" key={group.label}>
            <p className="app-sidebar__group-label">{group.label}</p>
            {group.items.map(({ page, label, to, icon: Icon }) => (
              <Link
                key={page}
                className={`app-sidebar__link${active === page ? ' app-sidebar__link--active' : ''}`}
                to={to}
                {...preloadEvents}
                aria-current={active === page ? 'page' : undefined}
                aria-label={label}
                title={collapsed ? label : undefined}
              >
                <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </div>
        ))}
        {!developerOnly && <div className="app-sidebar__group">
          <p className="app-sidebar__group-label">Workspace</p>
          <Link
            className={`app-sidebar__link${active === 'ai-test' ? ' app-sidebar__link--active' : ''}`}
            to="/ai-test"
            {...preloadEvents}
            aria-current={active === 'ai-test' ? 'page' : undefined}
            aria-label="Test AI" title={collapsed ? 'Test AI' : undefined}
          >
            <Settings2 size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>Test AI</span>
          </Link>
          <Link
            className={`app-sidebar__link${active === 'audio-test' ? ' app-sidebar__link--active' : ''}`}
            to="/audio-test"
            {...preloadEvents}
            aria-current={active === 'audio-test' ? 'page' : undefined}
            aria-label="Test audio" title={collapsed ? 'Test audio' : undefined}
          >
            <Phone size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>Test audio</span>
          </Link>
          <div className="app-sidebar__plan">
            <CircleDollarSign size={16} aria-hidden="true" />
            <span>Payments workspace</span>
            <WalletCards size={15} aria-hidden="true" />
          </div>
        </div>}
      </nav>
      <button className="app-sidebar__logout" type="button" onClick={logout} aria-label="Log out" title={collapsed ? 'Log out' : undefined}>
        <LogOut size={17} aria-hidden="true" />
        <span>Log out</span>
      </button>
    </aside>
  );
}
