import { Navigate, Route, Routes } from 'react-router-dom';
import DashboardPage from './pages/DashboardPage';
import AuthPage from './pages/AuthPage';
import RegisterPage from './pages/RegisterPage';
import CustomersPage from './pages/CustomersPage';
import CampaignsPage from './pages/CampaignsPage';
import CallsPage from './pages/CallsPage';
import OperationsPage from './pages/OperationsPage';
import TeamPage from './pages/TeamPage';
import AcceptInvitePage from './pages/AcceptInvitePage';
import AiTestPage from './pages/AiTestPage';

export default function App() {
  return (
    <Routes>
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
        path="/calls"
        element={localStorage.getItem('accessToken') ? <CallsPage /> : <Navigate to="/login" replace />}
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
        path="/team"
        element={localStorage.getItem('accessToken') ? <TeamPage /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/dashboard"
        element={localStorage.getItem('accessToken') ? <DashboardPage /> : <Navigate to="/login" replace />}
      />
      <Route path="*" element={<Navigate to={localStorage.getItem('accessToken') ? '/dashboard' : '/login'} replace />} />
    </Routes>
  );
}
