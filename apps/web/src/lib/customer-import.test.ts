import { describe, expect, it } from 'vitest';
import { parseCustomerCsv } from './customer-import';

describe('parseCustomerCsv', () => {
  it('parses quoted fields and defaults call consent to unverified', () => {
    expect(parseCustomerCsv(
      '\uFEFFcustomerName,mobileNumber,email,pendingAmount\r\n"Doe, Jane",+919876543210,jane@example.com,1250.50\r\n',
    )).toEqual([{
      customerName: 'Doe, Jane',
      mobileNumber: '+919876543210',
      email: 'jane@example.com',
      preferredLanguage: undefined,
      contractNumber: undefined,
      purchaseDescription: undefined,
      pendingAmount: 1250.5,
      dueDate: undefined,
      consentSource: undefined,
      consentStatus: 'UNVERIFIED',
    }]);
  });

  it('rejects rows without both required values', () => {
    expect(() => parseCustomerCsv('customerName,mobileNumber\n, +919876543210'))
      .toThrow('Customer name and mobile number are required on CSV row 2');
  });

  it('rejects malformed or unsafe consent and amount values', () => {
    expect(() => parseCustomerCsv('customerName,mobileNumber,pendingAmount\nA,+919876543210,-1'))
      .toThrow('Pending amount must be a non-negative number on CSV row 2');
    expect(() => parseCustomerCsv('customerName,mobileNumber,consentStatus\nA,+919876543210,YES'))
      .toThrow('Consent status is invalid on CSV row 2');
    expect(() => parseCustomerCsv('customerName,mobileNumber,consentStatus\nA,+919876543210,CONSENTED'))
      .toThrow('Consent source is required on CSV row 2');
  });
});
