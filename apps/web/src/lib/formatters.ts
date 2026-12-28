const moneyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

const fullDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'full',
  timeStyle: 'long',
  timeZone: 'Asia/Kolkata',
});

export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const amount = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(amount) ? moneyFormatter.format(amount) : '—';
}

function parseDateOnly(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : parseDateOnly(value) ?? new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}

export function formatFullDateTime(value: string | Date | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : fullDateTimeFormatter.format(date);
}

export function formatPhone(value: string | null | undefined, mask = false): string {
  if (!value) return '—';
  const digits = value.replace(/\D/g, '');
  const national = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (national.length === 10) {
    return mask ? `+91 ${national.slice(0, 2)}xxx xxxxx` : `+91 ${national.slice(0, 5)} ${national.slice(5)}`;
  }
  return value;
}

export function statusTone(value: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  const normalized = value.toUpperCase();
  if (['PAID', 'COMMITTED', 'COMPLETED', 'CONSENTED', 'HEALTHY', 'ACTIVE', 'KEPT'].includes(normalized)) return 'success';
  if (['PENDING', 'FOLLOW_UP', 'AWAITING_VERIFICATION', 'OVERDUE', 'BROKEN_PROMISE'].includes(normalized)) return 'warning';
  if (['FAILED', 'REFUSED', 'DISPUTED', 'OPTED_OUT', 'DEGRADED', 'BROKEN'].includes(normalized)) return 'danger';
  if (['SCHEDULED', 'PROMISE_TO_PAY', 'DRAFT', 'IN_PROGRESS', 'RUNNING', 'QUEUED'].includes(normalized)) return 'info';
  return 'neutral';
}

export function formatStatus(value: string): string {
  return value.toLowerCase().split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}
