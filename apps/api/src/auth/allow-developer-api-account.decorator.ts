import { SetMetadata } from '@nestjs/common';

export const DEVELOPER_API_ACCOUNT_ALLOWED = 'developerApiAccountAllowed';

export function AllowDeveloperApiAccount() {
  return SetMetadata(DEVELOPER_API_ACCOUNT_ALLOWED, true);
}
