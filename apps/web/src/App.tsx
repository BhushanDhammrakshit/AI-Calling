import { Navigate, Route, Routes } from 'react-router-dom';
import { ReactNode } from 'react';
import DashboardPage from './pages/DashboardPage';
import AuthPage from './pages/AuthPage';
import RegisterPage from './pages/RegisterPage';
import CustomersPage from './pages/CustomersPage';
import CampaignsPage from './pages/CampaignsPage';
import CampaignDetailPage from './pages/CampaignDetailPage';
import CallsPage from './pages/CallsPage';
import CallDetailPage from './pages/CallDetailPage';
import OperationsPage from './pages/OperationsPage';
import TeamPage from './pages/TeamPage';
import AcceptInvitePage from './pages/AcceptInvitePage';
import AiTestPage from './pages/AiTestPage';
import LandingPage from './pages/LandingPage';
import ProfilePage from './pages/ProfilePage';
import AgentPage from './pages/AgentPage';
import CompliancePage from './pages/CompliancePage';
import ReportsPage from './pages/ReportsPage';
import AudioTestPage from './pages/AudioTestPage';
import DeveloperApiPage from './pages/DeveloperApiPage';
import { getAccountType } from './lib/session';
import { isSuperAdmin } from './lib/user-role';
import AdminPage from './pages/AdminPage';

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

export default function App() {
  return (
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
  );
}
