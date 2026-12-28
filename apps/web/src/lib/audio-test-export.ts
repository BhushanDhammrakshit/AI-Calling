import ExcelJS from 'exceljs';

export interface AudioTestExportEvent {
  eventType: string;
  detail: string | null;
  createdAt: string;
}

export interface AudioTestExportCall {
  phoneNumber: string;
  position: number;
  status: string;
  statusDetail: string | null;
  providerRequestId: string | null;
  providerCallId: string | null;
  initiatedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  events: AudioTestExportEvent[];
}

export interface AudioTestExportBatch {
  id: string;
  status: string;
  totalCalls: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  calls: AudioTestExportCall[];
}

const tableStyle = 'TableStyleMedium2';
const titleFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF172554' } };
const titleFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 16 };

function excelDate(value: string | null) {
  return value ? new Date(value) : '';
}

function addTitle(sheet: ExcelJS.Worksheet, title: string, lastColumn: string, subtitle: string) {
  sheet.mergeCells(`A1:${lastColumn}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = title;
  titleCell.fill = titleFill;
  titleCell.font = titleFont;
  titleCell.alignment = { vertical: 'middle' };
  sheet.getRow(1).height = 30;
  sheet.mergeCells(`A2:${lastColumn}2`);
  sheet.getCell('A2').value = subtitle;
  sheet.getCell('A2').font = { italic: true, color: { argb: 'FF475569' } };
}

function addTable(
  sheet: ExcelJS.Worksheet,
  name: string,
  reference: string,
  columns: string[],
  rows: Array<Array<string | number | Date>>,
) {
  sheet.addTable({
    name,
    ref: reference,
    headerRow: true,
    totalsRow: false,
    style: { theme: tableStyle, showRowStripes: true },
    columns: columns.map((columnName) => ({ name: columnName, filterButton: true })),
    rows,
  });
  const headerRowNumber = Number(reference.match(/\d+$/)?.[0] ?? 1);
  for (let columnNumber = 1; columnNumber <= columns.length; columnNumber += 1) {
    const headerCell = sheet.getCell(headerRowNumber, columnNumber);
    headerCell.fill = titleFill;
    headerCell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerCell.alignment = { vertical: 'middle', wrapText: true };
  }
  sheet.getRow(headerRowNumber).height = 30;
}

export function createAudioTestWorkbook(batch: AudioTestExportBatch) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AI Calling';
  workbook.created = new Date();

  const summary = workbook.addWorksheet('Batch Summary');
  summary.columns = [{ width: 28 }, { width: 34 }];
  addTitle(summary, 'Audio Test Batch Report', 'B', `Created ${batch.createdAt}`);
  const completedCalls = batch.calls.filter((call) => call.status === 'COMPLETED').length;
  addTable(summary, 'BatchOverview', 'A4', ['Batch detail', 'Value'], [
    ['Batch ID', batch.id],
    ['Batch status', batch.status],
    ['Created at', excelDate(batch.createdAt)],
    ['Started at', excelDate(batch.startedAt)],
    ['Completed at', excelDate(batch.completedAt)],
    ['Total calls', batch.totalCalls],
    ['Completed calls', completedCalls],
    ['Other call statuses', batch.calls.length - completedCalls],
  ]);
  for (const rowNumber of [7, 8, 9]) {
    summary.getCell(`B${rowNumber}`).numFmt = 'dd mmm yyyy, hh:mm';
  }
  summary.views = [{ state: 'frozen', ySplit: 4 }];

  const callLogs = workbook.addWorksheet('Call Logs');
  callLogs.columns = [
    { width: 10 }, { width: 20 }, { width: 18 }, { width: 32 }, { width: 18 },
    { width: 23 }, { width: 23 }, { width: 23 }, { width: 38 }, { width: 38 },
  ];
  addTitle(callLogs, 'Batch Call Logs', 'J', `Batch ${batch.id} · ${batch.totalCalls} numbers`);
  callLogs.views = [{ state: 'frozen', ySplit: 4 }];
  addTable(
    callLogs,
    'AudioTestCalls',
    'A4',
    [
      'Call #',
      'Phone number',
      'Status',
      'Status detail',
      'Duration (seconds)',
      'Initiated at',
      'Answered at',
      'Ended at',
      'Provider request ID',
      'Provider call ID',
    ],
    batch.calls.map((call) => [
      call.position + 1,
      call.phoneNumber,
      call.status,
      call.statusDetail ?? '',
      call.durationSeconds ?? '',
      excelDate(call.initiatedAt),
      excelDate(call.answeredAt),
      excelDate(call.endedAt),
      call.providerRequestId ?? '',
      call.providerCallId ?? '',
    ]),
  );
  for (let rowNumber = 5; rowNumber < 5 + batch.calls.length; rowNumber += 1) {
    for (const column of [6, 7, 8]) {
      callLogs.getCell(rowNumber, column).numFmt = 'dd mmm yyyy, hh:mm';
    }
    callLogs.getCell(rowNumber, 2).numFmt = '@';
    const statusCell = callLogs.getCell(rowNumber, 3);
    const statusColors: Record<string, { fill: string; font: string }> = {
      COMPLETED: { fill: 'FFDCFCE7', font: 'FF166534' },
      FAILED: { fill: 'FFFEE2E2', font: 'FF991B1B' },
      NO_ANSWER: { fill: 'FFFEF3C7', font: 'FF92400E' },
      BUSY: { fill: 'FFFEF3C7', font: 'FF92400E' },
      CANCELLED: { fill: 'FFF1F5F9', font: 'FF475569' },
    };
    const colors = statusColors[String(statusCell.value)];
    if (colors) {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.fill } };
      statusCell.font = { bold: true, color: { argb: colors.font } };
    }
  }

  const eventHistory = workbook.addWorksheet('Event History');
  eventHistory.columns = [{ width: 10 }, { width: 20 }, { width: 22 }, { width: 48 }, { width: 23 }];
  addTitle(eventHistory, 'Provider Event History', 'E', `Batch ${batch.id}`);
  eventHistory.views = [{ state: 'frozen', ySplit: 4 }];
  addTable(
    eventHistory,
    'AudioTestEvents',
    'A4',
    ['Call #', 'Phone number', 'Event', 'Details', 'Event time'],
    batch.calls.flatMap((call) => call.events.map((event) => [
      call.position + 1,
      call.phoneNumber,
      event.eventType,
      event.detail ?? '',
      new Date(event.createdAt),
    ])),
  );
  for (let rowNumber = 5; rowNumber < 5 + batch.calls.reduce((count, call) => count + call.events.length, 0); rowNumber += 1) {
    eventHistory.getCell(rowNumber, 5).numFmt = 'dd mmm yyyy, hh:mm:ss';
    eventHistory.getCell(rowNumber, 2).numFmt = '@';
  }

  return workbook;
}
