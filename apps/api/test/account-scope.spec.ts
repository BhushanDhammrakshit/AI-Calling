import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { AccountScopeGuard } from '../src/auth/account-scope.guard';

function createContext(accountType?: 'BUSINESS' | 'DEVELOPER_API') {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        user: accountType ? { accountType } : undefined,
      }),
    }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

describe('AccountScopeGuard', () => {
  it('blocks developer-only accounts from business routes', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
    const guard = new AccountScopeGuard(reflector as never);

    expect(() => guard.canActivate(createContext('DEVELOPER_API')))
      .toThrow(ForbiddenException);
  });

  it('allows developer-only accounts on the developer API workspace', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(true) };
    const guard = new AccountScopeGuard(reflector as never);

    expect(guard.canActivate(createContext('DEVELOPER_API'))).toBe(true);
  });

  it('does not restrict business accounts', () => {
    const reflector = { getAllAndOverride: jest.fn() };
    const guard = new AccountScopeGuard(reflector as never);

    expect(guard.canActivate(createContext('BUSINESS'))).toBe(true);
    expect(reflector.getAllAndOverride).not.toHaveBeenCalled();
  });
});
