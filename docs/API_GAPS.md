# PromiseLine UI API gaps

The redesigned screens use the existing tenant-scoped API and do not change backend behavior. The following data and actions are not currently available; the UI labels these limitations instead of presenting them as persisted settings.

## Recommended additions

- **Call detail** — `GET /calls/:id`, scoped by `tenantId`, returning the call, customer/campaign summary, extracted payment fields, transcript messages (`speaker`, `text`, `timestamp`), recording URL, and an ordered provider-event timeline. Today, `GET /calls?limit=` returns at most 100 calls and `GET /calls/:id/ai-turns` returns AI turns only.
- **Call review** — `PATCH /calls/:id` for review state and outcome override, with an audit entry for actor, prior value, new value, and timestamp. Keep telephony `status` distinct from conversation `outcomeType`.
- **Overview/report filters** — date-bounded, tenant-scoped analytics with answered/no-answer/failed counts, promises/paid totals and rates, weekly promised-versus-collected values, and campaign aggregates. Current analytics use fixed latest-30-day/six-month windows and combine unsuccessful call states.
- **Campaign detail and lifecycle** — `GET /campaigns/:id` with recipient records and live counts; `POST /campaigns/:id/pause` and `/resume`; and create fields for a timezone-aware schedule and allowed calling window. Current create/start supports drafts and immediate queueing only.
- **Consent/compliance** — a paginated consent history and opt-out list, tenant-scoped audit events, and persisted calling-window, recording, and retention settings.
- **Agent configuration** — typed `GET/PUT /agent-settings` for voice, scripts/knowledge base, variable schema, calling hours, retry limits, extension limits, and escalation rules.
- **Business profile** — add spoken business name and IANA timezone to profile reads/updates.
- **Reports/usage** — date-range and campaign filters plus call minutes/cost and supported export formats.
- **Team** — `lastActiveAt`, role updates, and an explicit role-capabilities response. Existing roles are Business Owner, Business Manager, and Business Agent; invitation creation is Owner-only.

## Suggested response shapes

```ts
interface CallDetail {
  id: string;
  tenantId: string;
  status: 'QUEUED' | 'INITIATED' | 'RINGING' | 'IN_PROGRESS' | 'COMPLETED' | 'NO_ANSWER' | 'BUSY' | 'FAILED';
  outcomeType: string | null;
  durationSeconds: number | null;
  customer: { id: string; customerName: string; mobileNumber: string };
  campaign: { id: string; name: string } | null;
  extracted: { promisedAt: string | null; amount: string | null; reason: string | null };
  transcript: Array<{ speaker: 'CUSTOMER' | 'AGENT'; text: string; timestamp: string | null }>;
  recordingUrl: string | null;
  events: Array<{ type: string; occurredAt: string; detail?: string }>;
}

interface CampaignDetail {
  id: string;
  status: 'DRAFT' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'FAILED';
  progress: { total: number; queued: number; inProgress: number; completed: number; unsuccessful: number };
  outcomes: Record<string, number>;
  recipients: Array<{ callId: string; customerId: string; customerName: string; status: string; outcomeType: string | null }>;
}

interface ConsentRecordPage {
  items: Array<{
    id: string;
    customerId: string;
    status: 'UNVERIFIED' | 'CONSENTED' | 'OPTED_OUT';
    source: string | null;
    recordedAt: string | null;
    recordedBy: { id: string; name: string } | null;
  }>;
  total: number;
  page: number;
  pageSize: number;
}

interface AuditEvent {
  id: string;
  tenantId: string;
  actor: { id: string; name: string };
  action: string;
  targetType: string;
  targetId: string;
  occurredAt: string;
  changes: Array<{ field: string; previousValue: unknown; nextValue: unknown }>;
}

interface AgentSettings {
  voice: string;
  script: string;
  knowledgeBase: string;
  callingWindow: { start: string; end: string; timeZone: string };
  retry: { maxAttempts: number; rules: string };
  paymentExtensionLimitDays: number;
  escalationRules: string;
}

interface ComplianceSettings {
  callingWindow: { start: string; end: string; timeZone: string };
  recordingEnabled: boolean;
  retentionDays: number;
}

interface BusinessProfile {
  businessName: string;
  spokenBusinessName: string;
  timeZone: string;
  preferredLanguage: string;
  owner: { name: string; email: string; mobile: string };
}

interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastActiveAt: string | null;
  capabilities: string[];
}

interface ReportSummary {
  range: { start: string; end: string; timeZone: string };
  recoveredAmount: string;
  promisedAmount: string;
  callMinutes: number;
  callCost: string;
  campaigns: Array<{ id: string; name: string; calls: number; promises: number; recoveredAmount: string }>;
}
```

Suggested supporting endpoints include `GET /customers/:id/consent-history`, `GET /audit-events?page=&pageSize=`, `GET/PUT /compliance-settings`, `GET/PUT /agent-settings`, range-filtered `GET /dashboard/*` or `GET /reports/summary`, and a team response that includes last-active and capability data. Profile reads/updates should add `spokenBusinessName` and `timeZone`; commitment payment updates should accept the actual paid amount, method, and date.

When `VITE_ENABLE_API_GAP_PREVIEW=true` in a Vite development build, typed synthetic call transcript/timeline, agent configuration, compliance settings, and audit examples can be previewed. These are explicitly labeled, session-only UI previews; they are never sent to live endpoints and are disabled by default. No synthetic values are enabled in production.
