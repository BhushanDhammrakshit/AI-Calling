import { Link, useNavigate } from 'react-router-dom';
import BrandLogo from './BrandLogo';

export type AppPage =
  | 'dashboard'
  | 'customers'
  | 'campaigns'
  | 'calls'
  | 'operations'
  | 'ai-test'
  | 'team'
  | 'profile';

interface AppSidebarProps {
  active: AppPage;
}

const navigation: Array<{ page: AppPage; label: string; to: string }> = [
  { page: 'dashboard', label: 'Dashboard', to: '/dashboard' },
  { page: 'customers', label: 'Customers', to: '/customers' },
  { page: 'campaigns', label: 'Campaigns', to: '/campaigns' },
  { page: 'calls', label: 'Call history', to: '/calls' },
  { page: 'operations', label: 'Follow-ups & payments', to: '/operations' },
  { page: 'ai-test', label: 'Test AI', to: '/ai-test' },
  { page: 'team', label: 'Team', to: '/team' },
  { page: 'profile', label: 'Business profile', to: '/profile' },
];

export default function AppSidebar({ active }: AppSidebarProps) {
  const navigate = useNavigate();

  function logout() {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    navigate('/', { replace: true });
  }

  return (
    <aside className="app-sidebar">
      <Link className="app-sidebar__brand-link" to="/dashboard" aria-label="PromiseLine dashboard">
        <BrandLogo inverse />
      </Link>
      <nav className="app-sidebar__nav">
        {navigation.map((item) => (
          <Link
            key={item.page}
            className={`app-sidebar__link ${
              active === item.page
                ? 'app-sidebar__link--active'
                : ''
            }`}
            to={item.to}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <button
        className="app-sidebar__logout"
        type="button"
        onClick={logout}
      >
        Log out
      </button>
    </aside>
  );
}
