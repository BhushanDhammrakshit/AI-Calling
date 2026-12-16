import { NotFoundException } from '@nestjs/common';
import { CallsController } from '../src/calls/calls.controller';

describe('CallsController AI turn history', () => {
  it('returns turns only after verifying the call belongs to the active tenant', async () => {
    const turns = [{ id: 'turn-1', turnNumber: 1 }];
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({ id: 'call-1' }),
      },
      callAiTurn: {
        findMany: jest.fn().mockResolvedValue(turns),
      },
    };
    const controller = new CallsController(prisma as never);

    await expect(controller.findAiTurns(
      { user: { tenantId: 'tenant-1' } } as never,
      'call-1',
    )).resolves.toBe(turns);

    expect(prisma.call.findFirst).toHaveBeenCalledWith({
      where: { id: 'call-1', tenantId: 'tenant-1' },
      select: { id: true },
    });
    expect(prisma.callAiTurn.findMany).toHaveBeenCalledWith({
      where: { callId: 'call-1', tenantId: 'tenant-1' },
      orderBy: { turnNumber: 'asc' },
    });
  });

  it('does not disclose turns for a call owned by another tenant', async () => {
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      callAiTurn: {
        findMany: jest.fn(),
      },
    };
    const controller = new CallsController(prisma as never);

    await expect(controller.findAiTurns(
      { user: { tenantId: 'tenant-1' } } as never,
      'call-2',
    )).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.callAiTurn.findMany).not.toHaveBeenCalled();
  });
});
