import { Navigate, Route, Routes } from 'react-router-dom';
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

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/accept-invite" element={<AcceptInvitePage />} />
      <Route
        path="/customers"
        element={localStorage.getItem('accessToken') ? <CustomersPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/campaigns"
        element={localStorage.getItem('accessToken') ? <CampaignsPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/campaigns/:campaignId"
        element={localStorage.getItem('accessToken') ? <CampaignDetailPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/calls"
        element={localStorage.getItem('accessToken') ? <CallsPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/calls/:callId"
        element={localStorage.getItem('accessToken') ? <CallDetailPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/operations"
        element={localStorage.getItem('accessToken') ? <OperationsPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/ai-test"
        element={localStorage.getItem('accessToken') ? <AiTestPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/audio-test"
        element={localStorage.getItem('accessToken') ? <AudioTestPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/team"
        element={localStorage.getItem('accessToken') ? <TeamPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/agent"
        element={localStorage.getItem('accessToken') ? <AgentPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/compliance"
        element={localStorage.getItem('accessToken') ? <CompliancePage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/reports"
        element={localStorage.getItem('accessToken') ? <ReportsPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/profile"
        element={localStorage.getItem('accessToken') ? <ProfilePage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/dashboard"
        element={localStorage.getItem('accessToken') ? <DashboardPage /> : <Navigate to="/login" replace />}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
