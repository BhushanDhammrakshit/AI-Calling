import { CallOutcome } from '@prisma/client';
import { AiTestService } from '../src/ai-test/ai-test.service';

describe('AI test silence timeout', () => {
  it('ends the call as NO_RESPONSE when the customer remains silent', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      tenant: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tenant-1',
          name: 'Northstar',
          preferredLanguage: 'English',
        }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'customer-1',
          preferredLanguage: 'English',
        }),
      },
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          customerId: 'customer-1',
          campaign: { language: 'English' },
        }),
        updateMany,
      },
    };
    const service = new AiTestService(prisma as never);

    await expect(service.chat('tenant-1', {
      callId: 'call-1',
      customerId: 'customer-1',
      silence: true,
      messages: [{ role: 'user', content: 'No customer response was captured.' }],
    })).resolves.toEqual(expect.objectContaining({
      stage: 'COMPLETED',
      structured: expect.objectContaining({
        intent: 'NO_RESPONSE',
        call_status: CallOutcome.NO_RESPONSE,
        next_action: 'end_call',
      }),
    }));

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'call-1', tenantId: 'tenant-1' },
      data: expect.objectContaining({
        status: 'COMPLETED',
        outcomeType: CallOutcome.NO_RESPONSE,
        requiresFollowup: true,
      }),
    }));
  });
});
