export interface CustomerImportRow {
  customerName: string;
  mobileNumber: string;
  email?: string;
  preferredLanguage?: string;
  contractNumber?: string;
  purchaseDescription?: string;
  pendingAmount?: number;
  dueDate?: string;
  consentSource?: string;
  consentStatus?: 'UNVERIFIED' | 'CONSENTED' | 'OPTED_OUT';
}

export type CustomerCsvField = keyof CustomerImportRow;

export interface CustomerCsvPreviewRow {
  rowNumber: number;
  values: string[];
  error?: string;
}

export interface CustomerCsvPreview {
  headers: string[];
  rows: CustomerCsvPreviewRow[];
  customers: CustomerImportRow[];
}

export type CustomerCsvMapping = Partial<Record<CustomerCsvField, string>>;

function parseRecords(content: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      record.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      record.push(field);
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
      field = '';
      if (character === '\r' && content[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('The CSV has an unclosed quoted field');
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  return records;
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]/g, '');
}

function isConsentStatus(value: string): value is NonNullable<CustomerImportRow['consentStatus']> {
  return value === 'UNVERIFIED' || value === 'CONSENTED' || value === 'OPTED_OUT';
}

export function readCustomerCsvHeaders(content: string): string[] {
  const records = parseRecords(content.replace(/^\uFEFF/, ''));
  if (records.length < 2) throw new Error('The CSV must include a header and at least one customer');
  return records[0].map((header) => header.trim());
}

export function previewCustomerCsv(content: string, mapping: CustomerCsvMapping = {}): CustomerCsvPreview {
  const records = parseRecords(content.replace(/^\uFEFF/, ''));
  if (records.length < 2) throw new Error('The CSV must include a header and at least one customer');

  const sourceHeaders = records[0].map((header) => header.trim());
  const normalizedHeaders = sourceHeaders.map(normalizeHeader);
  const fields: CustomerCsvField[] = [
    'customerName',
    'mobileNumber',
    'email',
    'preferredLanguage',
    'contractNumber',
    'purchaseDescription',
    'pendingAmount',
    'dueDate',
    'consentSource',
    'consentStatus',
  ];
  const columns = Object.fromEntries(fields.map((field) => {
    const mappedHeader = mapping[field];
    const position = mappedHeader
      ? sourceHeaders.indexOf(mappedHeader)
      : normalizedHeaders.indexOf(normalizeHeader(field));
    return [field, position];
  })) as Record<CustomerCsvField, number>;
  const nameColumn = columns.customerName;
  const mobileColumn = columns.mobileNumber;
  if (nameColumn < 0 || mobileColumn < 0) {
    throw new Error('Map columns for customer name and mobile number before previewing');
  }

  const customers: CustomerImportRow[] = [];
  const rows = records.slice(1).map((record, rowIndex) => {
    const value = (field: CustomerCsvField) => {
      const position = columns[field];
      return position < 0 ? '' : (record[position] ?? '').trim();
    };
    const customerName = value('customerName');
    const mobileNumber = value('mobileNumber');
    let error: string | undefined;
    if (!customerName || !mobileNumber) {
      error = `Customer name and mobile number are required on CSV row ${rowIndex + 2}`;
    }

    const amountValue = value('pendingAmount');
    const pendingAmount = amountValue ? Number(amountValue) : undefined;
    if (!error && amountValue && (pendingAmount === undefined || !Number.isFinite(pendingAmount) || pendingAmount < 0)) {
      error = `Pending amount must be a non-negative number on CSV row ${rowIndex + 2}`;
    }

    const consent = value('consentStatus').toUpperCase() || 'UNVERIFIED';
    if (!error && !isConsentStatus(consent)) {
      error = `Consent status is invalid on CSV row ${rowIndex + 2}`;
    }
    const consentSource = value('consentSource');
    if (!error && consent === 'CONSENTED' && !consentSource) {
      error = `Consent source is required on CSV row ${rowIndex + 2}`;
    }

    if (!error) customers.push({
      customerName,
      mobileNumber,
      email: value('email') || undefined,
      preferredLanguage: value('preferredLanguage') || undefined,
      contractNumber: value('contractNumber') || undefined,
      purchaseDescription: value('purchaseDescription') || undefined,
      pendingAmount,
      dueDate: value('dueDate') || undefined,
      consentSource: consentSource || undefined,
      consentStatus: isConsentStatus(consent) ? consent : 'UNVERIFIED',
    });
    return { rowNumber: rowIndex + 2, values: record, error };
  });

  if (rows.length > 500) throw new Error('Import up to 500 customers per CSV file');
  return { headers: sourceHeaders, rows, customers };
}

export function parseCustomerCsv(content: string): CustomerImportRow[] {
  const preview = previewCustomerCsv(content);
  if (preview.rows.some((row) => row.error)) {
    throw new Error(preview.rows.find((row) => row.error)?.error ?? 'The CSV contains invalid rows');
  }
  return preview.customers;
}
