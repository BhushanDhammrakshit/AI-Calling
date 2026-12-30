import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ReactNode, lazy, Suspense, Component, useEffect } from 'react';
import LandingPage from './pages/LandingPage';
import { getAccountType } from './lib/session';
import { isSuperAdmin } from './lib/user-role';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const CampaignsPage = lazy(() => import('./pages/CampaignsPage'));
const CampaignDetailPage = lazy(() => import('./pages/CampaignDetailPage'));
const CallsPage = lazy(() => import('./pages/CallsPage'));
const CallDetailPage = lazy(() => import('./pages/CallDetailPage'));
const OperationsPage = lazy(() => import('./pages/OperationsPage'));
const TeamPage = lazy(() => import('./pages/TeamPage'));
const AcceptInvitePage = lazy(() => import('./pages/AcceptInvitePage'));
const AiTestPage = lazy(() => import('./pages/AiTestPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const AgentPage = lazy(() => import('./pages/AgentPage'));
const CompliancePage = lazy(() => import('./pages/CompliancePage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AudioTestPage = lazy(() => import('./pages/AudioTestPage'));
const DeveloperApiPage = lazy(() => import('./pages/DeveloperApiPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));

function protectedBusinessPage(page: ReactNode) {
  if (!localStorage.getItem('accessToken')) return <Navigate to="/login" replace />;
  if (getAccountType() === 'DEVELOPER_API') return <Navigate to="/api" replace />;
  return page;
}

function protectedPage(page: ReactNode) {
  return localStorage.getItem('accessToken') ? page : <Navigate to="/login?next=%2Fapi" replace />;
}

function protectedAdminPage(page: ReactNode) {
  if (!localStorage.getItem('accessToken')) return <Navigate to="/login?next=%2Fadmin" replace />;
  if (getAccountType() === 'DEVELOPER_API') return <Navigate to="/api" replace />;
  return isSuperAdmin() ? page : <Navigate to="/dashboard" replace />;
}

class PageBoundary extends Component<{children: ReactNode}> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <main className="p-8 text-center">
        <h1>We couldn’t load this page.</h1>
        <button className="mt-4 underline" onClick={() => window.location.reload()}>Reload page</button>
      </main>
    ) : this.props.children;
  }
}

const homeTitle = document.title;

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = new URL(pathname, canonical.href).href;
    const section = pathname.split('/')[1].replace(/-/g, ' ');
    document.title = section ? section[0].toUpperCase() + section.slice(1) + ' | PromiseLine' : homeTitle;
  }, [pathname]);
  return (
    <PageBoundary key={pathname}>
      <Suspense fallback={<p className="p-8 text-center" role="status">Loading page…</p>}>
        <Routes>
          <Route path="/" element={getAccountType() === 'DEVELOPER_API' ? <Navigate to="/api" replace /> : <LandingPage />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/accept-invite" element={<AcceptInvitePage />} />
          <Route
            path="/customers"
            element={protectedBusinessPage(<CustomersPage />)}
          />
          <Route
            path="/campaigns"
            element={protectedBusinessPage(<CampaignsPage />)}
          />
          <Route
            path="/campaigns/:campaignId"
            element={protectedBusinessPage(<CampaignDetailPage />)}
          />
          <Route
            path="/calls"
            element={protectedBusinessPage(<CallsPage />)}
          />
          <Route
            path="/calls/:callId"
            element={protectedBusinessPage(<CallDetailPage />)}
          />
          <Route
            path="/operations"
            element={protectedBusinessPage(<OperationsPage />)}
          />
          <Route
            path="/ai-test"
            element={protectedBusinessPage(<AiTestPage />)}
          />
          <Route
            path="/audio-test"
            element={protectedBusinessPage(<AudioTestPage />)}
          />
          <Route
            path="/api"
            element={protectedPage(<DeveloperApiPage />)}
          />
          <Route
            path="/team"
            element={protectedBusinessPage(<TeamPage />)}
          />
          <Route
            path="/agent"
            element={protectedBusinessPage(<AgentPage />)}
          />
          <Route
            path="/compliance"
            element={protectedBusinessPage(<CompliancePage />)}
          />
          <Route
            path="/reports"
            element={protectedBusinessPage(<ReportsPage />)}
          />
          <Route
            path="/profile"
            element={protectedBusinessPage(<ProfilePage />)}
          />
          <Route
            path="/dashboard"
            element={protectedBusinessPage(<DashboardPage />)}
          />
          <Route
            path="/admin"
            element={protectedAdminPage(<AdminPage />)}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </PageBoundary>
  );
}
