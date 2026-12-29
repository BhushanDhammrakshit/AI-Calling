import { describe, expect, it } from 'vitest';
import { getAccountType } from './session';
import { getCurrentRole } from './user-role';

function tokenWithPayload(payloadValue: Record<string, string>) {
  const payload = btoa(JSON.stringify(payloadValue))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `header.${payload}.signature`;
}

function tokenWithAccountType(accountType: string) {
  return tokenWithPayload({ accountType });
}

describe('getAccountType', () => {
  it('recognizes developer API accounts from their access token', () => {
    expect(getAccountType(tokenWithAccountType('DEVELOPER_API'))).toBe('DEVELOPER_API');
  });

  it('keeps existing and untyped tokens on the business account path', () => {
    expect(getAccountType(tokenWithAccountType('BUSINESS'))).toBe('BUSINESS');
    expect(getAccountType('malformed-token')).toBe('BUSINESS');
  });
});

describe('getCurrentRole', () => {
  it('recognizes the Super Admin role from an access token', () => {
    expect(getCurrentRole(tokenWithPayload({ role: 'Super Admin' }))).toBe('super admin');
  });
});
