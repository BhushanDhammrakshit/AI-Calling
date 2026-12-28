import { describe, expect, it } from 'vitest';
import { formatCallDuration, formatCallResult } from './call-formatters';

describe('call formatters', () => {
  it('derives a missing duration from the call start and end timestamps', () => {
    expect(formatCallDuration({
      status: 'COMPLETED',
      durationSeconds: null,
      startedAt: '2026-12-28T05:00:00.000Z',
      endedAt: '2026-12-28T05:02:04.000Z',
    })).toBe('2m 4s');
  });

  it('uses an explicit label instead of a dash when duration is unavailable', () => {
    expect(formatCallDuration({
      status: 'FAILED',
      durationSeconds: null,
      endedAt: null,
    })).toBe('Not recorded');
    expect(formatCallDuration({
      status: 'RINGING',
      durationSeconds: null,
      endedAt: null,
    })).toBe('In progress');
  });

  it('keeps telephony result labels separate from conversation outcomes', () => {
    expect(formatCallResult('NO_ANSWER')).toBe('No answer');
    expect(formatCallResult('COMPLETED')).toBe('Completed');
  });
});
