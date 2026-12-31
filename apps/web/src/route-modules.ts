export const routeModules = {
  '/dashboard': () => import('./pages/DashboardPage'),
  '/customers': () => import('./pages/CustomersPage'),
  '/campaigns': () => import('./pages/CampaignsPage'),
  '/calls': () => import('./pages/CallsPage'),
  '/operations': () => import('./pages/OperationsPage'),
  '/team': () => import('./pages/TeamPage'),
  '/ai-test': () => import('./pages/AiTestPage'),
  '/profile': () => import('./pages/ProfilePage'),
  '/agent': () => import('./pages/AgentPage'),
  '/compliance': () => import('./pages/CompliancePage'),
  '/reports': () => import('./pages/ReportsPage'),
  '/audio-test': () => import('./pages/AudioTestPage'),
  '/api': () => import('./pages/DeveloperApiPage'),
  '/admin': () => import('./pages/AdminPage'),
};

export function preloadPage(path: string) {
  if (Object.hasOwn(routeModules, path)) {
    // A speculative download must never interrupt the current page.
    void routeModules[path as keyof typeof routeModules]().catch(() => undefined);
  }
}
