import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { createAudioTestWorkbook } from './audio-test-export';

describe('createAudioTestWorkbook', () => {
  it('exports batch details, calls, and events with readable table formatting', async () => {
    const workbook = createAudioTestWorkbook({
      id: 'batch-12345678',
      status: 'COMPLETED',
      totalCalls: 1,
      createdAt: '2026-12-28T14:00:00.000Z',
      startedAt: '2026-12-28T14:01:00.000Z',
      completedAt: '2026-12-28T14:02:00.000Z',
      calls: [{
        phoneNumber: '+919322635362',
        position: 0,
        status: 'COMPLETED',
        statusDetail: 'Normal Hangup',
        providerRequestId: 'request-1',
        providerCallId: 'call-1',
        initiatedAt: '2026-12-28T14:01:00.000Z',
        answeredAt: '2026-12-28T14:01:03.000Z',
        endedAt: '2026-12-28T14:01:10.000Z',
        durationSeconds: 7,
        events: [{
          eventType: 'COMPLETED',
          detail: 'Plivo reported completed: Normal Hangup',
          createdAt: '2026-12-28T14:01:10.000Z',
        }],
      }],
    });

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Batch Summary',
      'Call Logs',
      'Event History',
    ]);

    const callLogs = workbook.getWorksheet('Call Logs');
    expect(callLogs?.getCell('B5').value).toBe('+919322635362');
    expect(callLogs?.getCell('E5').value).toBe(7);
    expect(callLogs?.getCell('D5').value).toBe('Normal Hangup');
    expect(callLogs?.getCell('A4').value).toBe('Call #');
    expect(callLogs?.getCell('A4').fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF172554' },
    });
    expect(callLogs?.getCell('C5').fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFDCFCE7' },
    });
    expect(workbook.getWorksheet('Event History')?.getCell('D5').value)
      .toBe('Plivo reported completed: Normal Hangup');

    const exportedBuffer = await workbook.xlsx.writeBuffer();
    const exportedWorkbook = new ExcelJS.Workbook();
    await exportedWorkbook.xlsx.load(exportedBuffer);
    expect(exportedWorkbook.getWorksheet('Call Logs')?.getCell('E5').value).toBe(7);
    expect(exportedWorkbook.getWorksheet('Call Logs')?.getCell('B5').value).toBe('+919322635362');
  });
});
