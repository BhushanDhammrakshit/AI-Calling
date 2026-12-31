import { expect, it } from 'vitest';
import { formatPaymentRate } from './payment-rate';

it('counts only paid and missed promises', () => {
  expect(formatPaymentRate({ PAID: 2, MISSED: 1, CANCELLED: 5, PENDING: 8 })).toBe('67%');
  expect(formatPaymentRate({ MISSED: 1 })).toBe('0%');
  expect(formatPaymentRate({ PENDING: 2 })).toBe('\u2014');
});
