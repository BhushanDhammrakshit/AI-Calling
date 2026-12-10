interface CustomerCallConsent {
  consentStatus: string | null;
  consentRecordedAt: Date | null;
  optedOutAt: Date | null;
  archivedAt: Date | null;
}

export function hasRecordedCallConsent(customer: CustomerCallConsent): boolean {
  return customer.consentStatus === 'CONSENTED' &&
    customer.consentRecordedAt !== null &&
    customer.optedOutAt === null &&
    customer.archivedAt === null;
}
