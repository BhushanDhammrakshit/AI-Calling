import { CallOutcome } from '@prisma/client';
import { finalizeCallOutcome } from '../../worker/src/call-outcomes';

describe('finalizeCallOutcome', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.SARVAM_API_KEY;
  });

  it('persists a transcript and creates outcome-derived operations once', async () => {
    process.env.SARVAM_API_KEY = 'test-key';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        choices: [{
          message: {
            content: JSON.stringify({
              outcomeType: 'PROMISE_TO_PAY',
              summary: 'The customer promised to pay INR 5000 on 2026-12-15.',
              promisedAmount: 5000,
              promisedAt: '2026-12-15T10:00:00.000Z',
              followUpAt: '2026-12-15T10:00:00.000Z',
            }),
          },
        }],
      }),
    } as never);

    const tx = {
      call: {
        findFirst: jest.fn().mockResolvedValue({ outcomeProcessedAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      paymentCommitment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'commitment-1' }),
      },
      followUp: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ dueAt: new Date('2026-12-15T10:00:00.000Z') }),
        create: jest.fn().mockResolvedValue({ id: 'follow-up-1' }),
      },
      customer: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({
          outcomeProcessedAt: null,
          endedAt: new Date('2026-12-11T12:00:00.000Z'),
          customer: { pendingAmount: { toNumber: () => 5000 } },
        }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)),
    };

    await finalizeCallOutcome(prisma as never, {
      callId: 'call-1',
      tenantId: 'tenant-1',
      customerId: 'customer-1',
      messages: [
        { role: 'assistant', content: 'Can you pay this month?' },
        { role: 'user', content: 'I can pay 5000 on December 15.' },
      ],
    });

    expect(tx.call.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', tenantId: 'tenant-1', outcomeProcessedAt: null },
      data: expect.objectContaining({
        outcomeType: CallOutcome.PROMISE_TO_PAY,
        transcript: expect.stringContaining('I can pay 5000'),
        summary: expect.stringContaining('promised to pay'),
      }),
    });
    expect(tx.paymentCommitment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        callId: 'call-1',
        amount: 5000,
      }),
    });
    expect(tx.followUp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        callId: 'call-1',
      }),
    });
  });

  it('does not reprocess a completed call', async () => {
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({ outcomeProcessedAt: new Date() }),
      },
      $transaction: jest.fn(),
    };

    await finalizeCallOutcome(prisma as never, {
      callId: 'call-1',
      tenantId: 'tenant-1',
      customerId: 'customer-1',
      messages: [],
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('persists a disconnect as a separate call outcome', async () => {
    const tx = {
      call: {
        findFirst: jest.fn().mockResolvedValue({ outcomeProcessedAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      paymentCommitment: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      followUp: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ dueAt: new Date('2026-12-12T10:00:00.000Z') }),
        create: jest.fn().mockResolvedValue({ id: 'follow-up-1' }),
      },
      customer: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({
          outcomeProcessedAt: null,
          endedAt: new Date('2026-12-11T12:00:00.000Z'),
          outcomeType: null,
          customer: { pendingAmount: { toNumber: () => 5000 } },
        }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)),
    };

    await finalizeCallOutcome(prisma as never, {
      callId: 'call-1',
      tenantId: 'tenant-1',
      customerId: 'customer-1',
      messages: [],
      fallbackOutcome: CallOutcome.CALL_DISCONNECTED,
      workflowOutcome: {
        conversationStage: 'PAYMENT_REMINDER',
        promisedPaymentDate: null,
        paymentReason: null,
        paymentClaimedPaid: false,
        requiresFollowup: true,
        followUpReason: 'Call disconnected during the conversation.',
      },
    });

    expect(tx.call.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', tenantId: 'tenant-1', outcomeProcessedAt: null },
      data: expect.objectContaining({
        outcomeType: CallOutcome.CALL_DISCONNECTED,
        conversationStage: 'PAYMENT_REMINDER',
        requiresFollowup: true,
      }),
    });
  });

  it('persists silence as NO_RESPONSE instead of an opt-out', async () => {
    const tx = {
      call: {
        findFirst: jest.fn().mockResolvedValue({ outcomeProcessedAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      paymentCommitment: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      followUp: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ dueAt: new Date('2026-12-12T10:00:00.000Z') }),
        create: jest.fn().mockResolvedValue({ id: 'follow-up-1' }),
      },
      customer: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({
          outcomeProcessedAt: null,
          endedAt: new Date('2026-12-11T12:00:00.000Z'),
          outcomeType: CallOutcome.NO_RESPONSE,
          customer: { pendingAmount: { toNumber: () => 5000 } },
        }),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)),
    };

    await finalizeCallOutcome(prisma as never, {
      callId: 'call-1',
      tenantId: 'tenant-1',
      customerId: 'customer-1',
      messages: [],
      fallbackOutcome: CallOutcome.NO_RESPONSE,
      workflowOutcome: {
        conversationStage: 'COMPLETED',
        promisedPaymentDate: null,
        paymentReason: null,
        paymentClaimedPaid: false,
        requiresFollowup: true,
        followUpReason: 'Customer did not respond.',
      },
    });

    expect(tx.call.updateMany).toHaveBeenCalledWith({
      where: { id: 'call-1', tenantId: 'tenant-1', outcomeProcessedAt: null },
      data: expect.objectContaining({
        outcomeType: CallOutcome.NO_RESPONSE,
        conversationStage: 'COMPLETED',
      }),
    });
  });
});
