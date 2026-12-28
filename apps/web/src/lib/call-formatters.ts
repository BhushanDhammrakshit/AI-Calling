import { formatStatus } from './formatters';

interface CallDurationFields {
  durationSeconds: number | null;
  startedAt?: string | null;
  endedAt: string | null;
  status: string;
}

export function formatCallDuration(call: CallDurationFields): string {
  if (call.durationSeconds !== null && call.durationSeconds !== undefined) {
    const minutes = Math.floor(call.durationSeconds / 60);
    const seconds = call.durationSeconds % 60;
    return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;
  }
  if (call.startedAt && call.endedAt) {
    const seconds = Math.max(0, Math.round((new Date(call.endedAt).getTime() - new Date(call.startedAt).getTime()) / 1000));
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  if (['QUEUED', 'INITIATED', 'RINGING', 'IN_PROGRESS'].includes(call.status)) return 'In progress';
  return 'Not recorded';
}

export function formatCallResult(status: string): string {
  const outcomes: Record<string, string> = {
    COMPLETED: 'Completed',
    NO_ANSWER: 'No answer',
    BUSY: 'Busy',
    FAILED: 'Failed',
    IN_PROGRESS: 'In progress',
    INITIATED: 'Calling',
    RINGING: 'Ringing',
    QUEUED: 'Queued',
  };
  return outcomes[status] ?? formatStatus(status);
}
