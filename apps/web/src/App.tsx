import { ConfirmationProvider } from './components/Confirmation';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ReactNode, lazy, Suspense, Component, useEffect } from 'react';
import { routeModules } from './route-modules';
import AuthPage from './pages/AuthPage';
import RegisterPage from './pages/RegisterPage';
import AppSidebar from './components/AppSidebar';
import InternalLayout from './components/InternalLayout';
import { Skeleton, SkeletonRows } from './components/InternalUi';
import { workspacePage } from './workspace-pages';
import LandingPage from './pages/LandingPage';
import { getAccountType } from './lib/session';
import { isSuperAdmin } from './lib/user-role';

const DashboardPage = lazy(routeModules['/dashboard']);
const CustomersPage = lazy(routeModules['/customers']);
const CampaignsPage = lazy(routeModules['/campaigns']);
const CampaignDetailPage = lazy(() => import('./pages/CampaignDetailPage'));
const CallsPage = lazy(routeModules['/calls']);
const CallDetailPage = lazy(() => import('./pages/CallDetailPage'));
const OperationsPage = lazy(routeModules['/operations']);
const TeamPage = lazy(routeModules['/team']);
const AcceptInvitePage = lazy(() => import('./pages/AcceptInvitePage'));
const AiTestPage = lazy(routeModules['/ai-test']);
const ProfilePage = lazy(routeModules['/profile']);
const AgentPage = lazy(routeModules['/agent']);
const CompliancePage = lazy(routeModules['/compliance']);
const ReportsPage = lazy(routeModules['/reports']);
const AudioTestPage = lazy(routeModules['/audio-test']);
const DeveloperApiPage = lazy(routeModules['/api']);
const AdminPage = lazy(routeModules['/admin']);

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
  const page = workspacePage(pathname);
  const content = (
    <PageBoundary key={pathname}>
      <Suspense fallback={page ? <WorkspaceSkeleton page={page} /> : <SkeletonRows label="Opening invitation" />}>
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
  if (!page || !localStorage.getItem('accessToken')) return content;
  return (
    <main className="internal-shell">
      <AppSidebar active={page.active} />
      <ConfirmationProvider key={pathname}>{content}</ConfirmationProvider>
    </main>
  );
}

function WorkspaceSkeleton({ page }: { page: NonNullable<ReturnType<typeof workspacePage>> }) {
  const list = page.active === 'customers' || page.active === 'campaigns';
  const metrics = list ? 3 : page.active === 'dashboard' ? 5 : ['reports', 'developer-api', 'admin'].includes(page.active) ? 4 : 0;
  return (
    <InternalLayout>
      <div aria-busy="true">
        {metrics > 0 && (
          <div className={list ? 'pl-kpi-strip pl-customer-kpis' : 'pl-kpi-strip'}>
            {Array.from({ length: metrics }, (_, index) => (
              <div className="metric-card" key={index}>
                <Skeleton className="w-24" />
                <Skeleton className="pl-stat-skeleton" />
              </div>
            ))}
          </div>
        )}
        <SkeletonRows label={`Loading ${page.title}`} />
      </div>
    </InternalLayout>
  );
}
