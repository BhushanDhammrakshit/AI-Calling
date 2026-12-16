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

export function parseCustomerCsv(content: string): CustomerImportRow[] {
  const records = parseRecords(content.replace(/^\uFEFF/, ''));
  if (records.length < 2) throw new Error('The CSV must include a header and at least one customer');

  const headers = records[0].map(normalizeHeader);
  const column = (name: string) => headers.indexOf(name);
  const nameColumn = column('customername');
  const mobileColumn = column('mobilenumber');
  if (nameColumn < 0 || mobileColumn < 0) {
    throw new Error('CSV headers must include customerName and mobileNumber');
  }

  const customers = records.slice(1).map((record, rowIndex) => {
    const value = (name: string) => {
      const position = column(name);
      return position < 0 ? '' : (record[position] ?? '').trim();
    };
    const customerName = (record[nameColumn] ?? '').trim();
    const mobileNumber = (record[mobileColumn] ?? '').trim();
    if (!customerName || !mobileNumber) {
      throw new Error(`Customer name and mobile number are required on CSV row ${rowIndex + 2}`);
    }

    const amountValue = value('pendingamount');
    const pendingAmount = amountValue ? Number(amountValue) : undefined;
    if (amountValue && (pendingAmount === undefined || !Number.isFinite(pendingAmount) || pendingAmount < 0)) {
      throw new Error(`Pending amount must be a non-negative number on CSV row ${rowIndex + 2}`);
    }

    const consent = value('consentstatus').toUpperCase() || 'UNVERIFIED';
    if (!isConsentStatus(consent)) {
      throw new Error(`Consent status is invalid on CSV row ${rowIndex + 2}`);
    }
    const consentSource = value('consentsource');
    if (consent === 'CONSENTED' && !consentSource) {
      throw new Error(`Consent source is required on CSV row ${rowIndex + 2}`);
    }

    return {
      customerName,
      mobileNumber,
      email: value('email') || undefined,
      preferredLanguage: value('preferredlanguage') || undefined,
      contractNumber: value('contractnumber') || undefined,
      purchaseDescription: value('purchasedescription') || undefined,
      pendingAmount,
      dueDate: value('duedate') || undefined,
      consentSource: consentSource || undefined,
      consentStatus: consent,
    };
  });

  if (customers.length > 500) throw new Error('Import up to 500 customers per CSV file');
  return customers;
}
