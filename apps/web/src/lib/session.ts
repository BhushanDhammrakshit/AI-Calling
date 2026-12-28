export type AccountType = 'BUSINESS' | 'DEVELOPER_API';

export function getAccountType(accessToken = localStorage.getItem('accessToken')): AccountType {
  if (!accessToken) return 'BUSINESS';
  const payload = accessToken.split('.')[1];
  if (!payload) return 'BUSINESS';
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as {
      accountType?: string;
    };
    return decoded.accountType === 'DEVELOPER_API' ? 'DEVELOPER_API' : 'BUSINESS';
  } catch {
    return 'BUSINESS';
  }
}

export function isDeveloperApiAccount(): boolean {
  return getAccountType() === 'DEVELOPER_API';
}
