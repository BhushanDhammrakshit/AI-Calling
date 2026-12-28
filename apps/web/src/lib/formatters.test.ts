import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatMoney, formatPhone } from './formatters';

describe('formatters', () => {
  it('formats INR with Indian digit grouping', () => {
    expect(formatMoney(120000)).toBe('₹1,20,000');
    expect(formatMoney('1250.5')).toBe('₹1,250.5');
  });

  it('formats date-only strings without a time or timezone shift', () => {
    expect(formatDate('2026-12-28')).toBe('28 Dec 2026');
  });

  it('formats timestamps in the India workspace timezone', () => {
    expect(formatDateTime('2026-12-28T00:00:00.000Z')).toContain('28 Dec 2026');
    expect(formatDateTime('not-a-date')).toBe('—');
  });

  it('formats Indian phone numbers and masks them for restricted roles', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
    expect(formatPhone('9876543210', true)).toBe('+91 98xxx xxxxx');
  });
});
