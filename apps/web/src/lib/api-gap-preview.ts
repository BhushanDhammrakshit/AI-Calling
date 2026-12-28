export interface AuditEventPreview {
  id: string;
  actor: string;
  action: string;
  target: string;
  occurredAt: string;
}

export interface CallEventPreview {
  id: string;
  label: string;
  occurredAt: string;
}

export interface CallTranscriptPreview {
  id: string;
  speaker: 'Customer' | 'PromiseLine AI';
  text: string;
  occurredAt: string;
}

export interface AgentSettingsPreview {
  voice: string;
  openingScript: string;
  callingStart: string;
  callingEnd: string;
  retryRules: string;
  maxAttempts: number;
  extensionLimitDays: number;
  escalationRule: string;
}

export interface ComplianceSettingsPreview {
  callingStart: string;
  callingEnd: string;
  recordingEnabled: boolean;
  retentionDays: number;
}

export const apiGapPreviewEnabled =
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_API_GAP_PREVIEW === 'true';

export const callTranscriptPreview: CallTranscriptPreview[] = [
  {
    id: 'preview-transcript-1',
    speaker: 'PromiseLine AI',
    text: 'Hello, I’m calling on behalf of your business about a pending payment.',
    occurredAt: '2026-12-12T10:15:18+05:30',
  },
  {
    id: 'preview-transcript-2',
    speaker: 'Customer',
    text: 'I can make the payment by Friday.',
    occurredAt: '2026-12-12T10:15:42+05:30',
  },
];

export const defaultAgentSettingsPreview: AgentSettingsPreview = {
  voice: 'Indian English · neutral',
  openingScript: 'Hello {{customer_name}}, I’m calling about your pending balance of {{amount}}.',
  callingStart: '09:00',
  callingEnd: '18:00',
  retryRules: 'Retry unanswered calls on the next business day',
  maxAttempts: 3,
  extensionLimitDays: 30,
  escalationRule: 'Escalate disputes to a team member',
};

export const defaultComplianceSettingsPreview: ComplianceSettingsPreview = {
  callingStart: '09:00',
  callingEnd: '18:00',
  recordingEnabled: false,
  retentionDays: 90,
};

export const callEventPreview: CallEventPreview[] = [
  { id: 'preview-call-event-1', label: 'Ringing', occurredAt: '2026-12-12T10:15:05+05:30' },
  { id: 'preview-call-event-2', label: 'Answered', occurredAt: '2026-12-12T10:15:16+05:30' },
  { id: 'preview-call-event-3', label: 'Call ended', occurredAt: '2026-12-12T10:17:42+05:30' },
];

export const auditEventPreview: AuditEventPreview[] = [
  {
    id: 'preview-consent-1',
    actor: 'Workspace Owner (preview)',
    action: 'Consent status changed',
    target: 'Customer record (sample)',
    occurredAt: '2026-12-12T10:15:00+05:30',
  },
  {
    id: 'preview-optout-1',
    actor: 'Workspace Manager (preview)',
    action: 'Do-not-call status recorded',
    target: 'Customer record (sample)',
    occurredAt: '2026-12-10T15:40:00+05:30',
  },
];
