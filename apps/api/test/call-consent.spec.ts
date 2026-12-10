import { hasRecordedCallConsent } from '../src/customers/call-consent';

describe('hasRecordedCallConsent', () => {
  const consented = {
    consentStatus: 'CONSENTED',
    consentRecordedAt: new Date('2026-01-01T00:00:00.000Z'),
    optedOutAt: null,
    archivedAt: null,
  };

  it('allows only active customers with recorded consent and no opt-out', () => {
    expect(hasRecordedCallConsent(consented)).toBe(true);
    expect(hasRecordedCallConsent({ ...consented, consentStatus: 'UNVERIFIED' })).toBe(false);
    expect(hasRecordedCallConsent({ ...consented, consentRecordedAt: null })).toBe(false);
    expect(hasRecordedCallConsent({ ...consented, optedOutAt: new Date() })).toBe(false);
    expect(hasRecordedCallConsent({ ...consented, archivedAt: new Date() })).toBe(false);
  });
});
