import type { AppPage } from './components/AppSidebar';
import type { routeModules } from './route-modules';

interface WorkspacePage {
  active: AppPage;
  title: string;
  eyebrow: string;
  description?: string;
}

const pages = {
  '/dashboard': { active: 'dashboard', eyebrow: 'Your business at a glance', title: 'Overview' },
  '/customers': { active: 'customers', eyebrow: 'Manage', title: 'Customers', description: "Keep balances, consent, and next steps together." },
  '/campaigns': { active: 'campaigns', eyebrow: 'Manage', title: 'Campaigns', description: "Plan multilingual outreach and keep each launch easy to monitor." },
  '/calls': { active: 'calls', eyebrow: 'Operate', title: 'Calls', description: "Review call results, conversation outcomes, and follow-up needs." },
  '/operations': { active: 'operations', eyebrow: 'Operate', title: 'Follow-ups & promises', description: "One inbox for callbacks and payment commitments." },
  '/team': { active: 'team', eyebrow: 'Workspace', title: 'Team', description: "Manage workspace access and share secure invitations." },
  '/ai-test': { active: 'ai-test', eyebrow: 'Realistic browser call simulation', title: 'Test the AI call', description: "Use a campaign, speak naturally, interrupt the AI, and review the persisted call outcome." },
  '/profile': { active: 'profile', eyebrow: 'Configure', title: 'Business profile', description: "Keep your workspace and owner contact details current." },
  '/agent': { active: 'agent', eyebrow: 'Configure', title: 'Agent', description: "Choose the languages used for speech and recognition." },
  '/compliance': { active: 'compliance', eyebrow: 'Configure', title: 'Compliance', description: "Review consent and opt-out status recorded on customer profiles." },
  '/reports': { active: 'reports', eyebrow: 'Manage', title: 'Reports', description: "Review recovery performance, call outcomes, and campaign activity." },
  '/audio-test': { active: 'audio-test', eyebrow: 'Workspace', title: 'Test audio', description: "Preview the recording, then play it to consenting recipients one call at a time." },
  '/api': { active: 'developer-api', eyebrow: 'Build with PromiseLine', title: 'Calling API', description: "Manage credentials and audio, track API usage, and integrate call batches with your application." },
  '/admin': { active: 'admin', eyebrow: 'Platform', title: 'Admin dashboard', description: "Review users and call activity across all accounts." },
} satisfies Record<keyof typeof routeModules, WorkspacePage>;

export function workspacePage(pathname: string): WorkspacePage | undefined {
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  if (/^\/calls\/[^/]+$/.test(path)) return { ...pages['/calls'], title: 'Call details', eyebrow: 'Call details', description: undefined };
  if (/^\/campaigns\/[^/]+$/.test(path)) return { ...pages['/campaigns'], title: 'Campaign', eyebrow: 'Campaign details', description: undefined };
  return Object.hasOwn(pages, path) ? pages[path as keyof typeof pages] : undefined;
}
