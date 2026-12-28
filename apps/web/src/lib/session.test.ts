import { describe, expect, it } from 'vitest';
import { getAccountType } from './session';

function tokenWithAccountType(accountType: string) {
  const payload = btoa(JSON.stringify({ accountType }))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `header.${payload}.signature`;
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
