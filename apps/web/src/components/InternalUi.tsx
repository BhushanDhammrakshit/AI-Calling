import { ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, TriangleAlert, X } from 'lucide-react';
import { formatDate, formatDateTime, formatFullDateTime, formatMoney, formatPhone, formatStatus, statusTone } from '../lib/formatters';

export { statusTone };

export function Button({
  children,
  variant = 'primary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  return <button className={`pl-button pl-button--${variant} ${className}`} {...props}>{children}</button>;
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`pl-input ${props.className ?? ''}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`pl-input pl-select ${props.className ?? ''}`} />;
}

export function Card({ children, className = '', ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={`pl-card ${className}`} {...props}>{children}</section>;
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ value: string; label: string; count?: number }>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="pl-tabs" role="tablist" aria-label="Page sections">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          className={`pl-tab${value === tab.value ? ' pl-tab--active' : ''}`}
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          onClick={() => onChange(tab.value)}
        >
          {tab.label}{tab.count !== undefined && <span className="pl-tab__count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

function Overlay({
  open,
  title,
  onClose,
  children,
  className = '',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const firstFocusable = dialog?.querySelector<HTMLElement>(focusableSelector);
    (firstFocusable ?? dialog)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const focusable = Array.from(dialog.querySelectorAll(focusableSelector)) as HTMLElement[];
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="pl-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section
        ref={(element) => { dialogRef.current = element; }}
        className={`pl-dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="pl-dialog__header">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" type="button" onClick={onClose} aria-label="Close dialog"><X size={18} /></Button>
        </header>
        <div className="pl-dialog__content">{children}</div>
      </section>
    </div>,
    document.body,
  );
}

export function Dialog(props: { open: boolean; title: string; onClose: () => void; children: ReactNode; className?: string }) {
  return <Overlay {...props} />;
}

export function Drawer(props: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return <Overlay {...props} className="pl-dialog--drawer" />;
}

export function Sheet(props: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return <Overlay {...props} className="pl-dialog--sheet" />;
}

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return <span className="pl-tooltip" title={label}>{children}</span>;
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="pl-empty-state">
      <div className="pl-empty-state__icon" aria-hidden="true">{icon ?? <CircleHelp size={21} />}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`pl-skeleton ${className}`} aria-hidden="true" />;
}

export function SkeletonRows({ label }: { label: string }) {
  return (
    <div className="pl-list-skeleton" role="status" aria-label={label}>
      {[1, 2, 3, 4].map(row => <Skeleton key={row} />)}
    </div>
  );
}

export function StatCard({
  label,
  loading = false,
  value,
  tone = 'default',
  caption,
  icon,
}: {
  label: string;
  value: ReactNode;
  loading?: boolean;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  caption?: string;
  icon?: ReactNode;
}) {
  return (
    <article className="metric-card" aria-busy={loading}>
      <div className="metric-card__heading"><p>{label}</p>{icon && <span aria-hidden="true">{icon}</span>}</div>
      <strong className={`metric-card__value metric-card__value--${tone}`}>{loading ? <Skeleton className="pl-stat-skeleton" /> : value}</strong>
      {caption && <small>{caption}</small>}
    </article>
  );
}

export function ChartCard({
  title,
  children,
  className = '',
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`chart-card ${className}`}>
      <h2>{title}</h2>
      <div className="chart-card__body">{children}</div>
    </section>
  );
}

export function StatusBadge({ value, children }: { value?: string; children?: ReactNode }) {
  const text = children ?? (value ? formatStatus(value) : 'Unknown');
  const tone = statusTone(value ?? String(text));
  const Icon = tone === 'success' ? Check : tone === 'warning' ? Clock3 : tone === 'danger' ? TriangleAlert : null;
  return <span className={`status-pill status-pill--${tone}`}>{Icon && <Icon size={12} aria-hidden="true" />}{text}</span>;
}

export function StatusPill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }) {
  const Icon = tone === 'success' ? Check : tone === 'warning' ? Clock3 : tone === 'danger' ? TriangleAlert : null;
  return <span className={`status-pill status-pill--${tone}`}>{Icon && <Icon size={12} aria-hidden="true" />}{children}</span>;
}

export function MoneyText({ value, className = '' }: { value: number | string | null | undefined; className?: string }) {
  return <span className={`tabular-nums ${className}`}>{formatMoney(value)}</span>;
}

export function DateText({ value, dateOnly = false }: { value: string | Date | null | undefined; dateOnly?: boolean }) {
  const full = dateOnly ? undefined : formatFullDateTime(value);
  return <time dateTime={value instanceof Date ? value.toISOString() : value ?? undefined} title={full}>
    {dateOnly ? formatDate(value) : formatDateTime(value)}
  </time>;
}

export function PhoneText({ value, masked = false }: { value: string | null | undefined; masked?: boolean }) {
  return <span>{formatPhone(value, masked)}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="internal-page-header">
      <div>
        {eyebrow && <p className="internal-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="internal-description">{description}</p>}
      </div>
      {actions && <div className="internal-header-actions">{actions}</div>}
    </header>
  );
}

export interface DataTableColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  searchable?: (row: T) => string;
  defaultHidden?: boolean;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  empty,
  pageSize = 10,
  showSearch = true,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  pageSize?: number;
  showSearch?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ id: string; direction: 'asc' | 'desc' } | null>(null);
  const [hidden, setHidden] = useState<string[]>(columns.filter((column) => column.defaultHidden).map((column) => column.id));
  const [selected, setSelected] = useState<string[]>([]);
  const visibleColumns = columns.filter((column) => !hidden.includes(column.id));
  const matchingRows = useMemo(() => rows.filter((row) => !search || columns.some((column) =>
    column.searchable?.(row).toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  )), [columns, rows, search]);
  const sortedRows = useMemo(() => {
    if (!sort) return matchingRows;
    const column = columns.find((item) => item.id === sort.id);
    if (!column?.sortValue) return matchingRows;
    return [...matchingRows].sort((left, right) => {
      const a = column.sortValue?.(left) ?? '';
      const b = column.sortValue?.(right) ?? '';
      const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
      return sort.direction === 'asc' ? comparison : -comparison;
    });
  }, [columns, matchingRows, sort]);
  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleRows = sortedRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  function toggleSort(id: string) {
    setSort((current) => current?.id === id
      ? { id, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { id, direction: 'asc' });
  }

  return (
    <section className="pl-data-table">
      <div className="pl-data-table__toolbar">
        {showSearch && <Input aria-label="Search table" placeholder="Search..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />}
        <details className="pl-column-menu">
          <summary><ChevronDown size={14} /> Columns</summary>
          <div>{columns.map((column) => (
            <label key={column.id}>
              <input
                type="checkbox"
                checked={!hidden.includes(column.id)}
                onChange={(event) => setHidden((current) => event.target.checked ? current.filter((id) => id !== column.id) : [...current, column.id])}
              />
              {column.header}
            </label>
          ))}</div>
        </details>
        {selected.length > 0 && <span className="pl-data-table__selection">{selected.length} selected</span>}
      </div>
      <div className="pl-data-table__scroll">
        <table className="internal-table">
          <thead><tr>
            <th><input
              type="checkbox"
              aria-label="Select all visible rows"
              checked={visibleRows.length > 0 && visibleRows.every((row) => selected.includes(rowKey(row)))}
              onChange={(event) => setSelected((current) => event.target.checked
                ? Array.from(new Set([...current, ...visibleRows.map(rowKey)]))
                : current.filter((id) => !visibleRows.some((row) => rowKey(row) === id)))}
            /></th>
            {visibleColumns.map((column) => <th key={column.id}>
              {column.sortValue ? <button type="button" onClick={() => toggleSort(column.id)}>{column.header}{sort?.id === column.id ? sort.direction === 'asc' ? ' ↑' : ' ↓' : ''}</button> : column.header}
            </th>)}
          </tr></thead>
          <tbody>
            {visibleRows.map((row) => <tr key={rowKey(row)}>
              <td><input type="checkbox" aria-label={`Select row ${rowKey(row)}`} checked={selected.includes(rowKey(row))} onChange={(event) => setSelected((current) => event.target.checked ? [...current, rowKey(row)] : current.filter((id) => id !== rowKey(row)))} /></td>
              {visibleColumns.map((column) => <td key={column.id}>{column.cell(row)}</td>)}
            </tr>)}
          </tbody>
        </table>
        {sortedRows.length === 0 && (empty ?? <EmptyState title="No results" description="Try changing your search or filters." />)}
      </div>
      <footer className="pl-data-table__footer">
        <span>{sortedRows.length === 0 ? '0 results' : `${currentPage * pageSize + 1}–${Math.min((currentPage + 1) * pageSize, sortedRows.length)} of ${sortedRows.length}`}</span>
        <div>
          <button type="button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft size={16} /></button>
          <span>Page {currentPage + 1} of {pageCount}</span>
          <button type="button" aria-label="Next page" disabled={currentPage >= pageCount - 1} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}><ChevronRight size={16} /></button>
        </div>
      </footer>
    </section>
  );
}
