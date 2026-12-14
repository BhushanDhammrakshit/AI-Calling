import { ReactNode } from 'react';

export function StatCard({
  label,
  value,
  tone = 'default',
  caption,
}: {
  label: string;
  value: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  caption?: string;
}) {
  return (
    <article className="metric-card">
      <p>{label}</p>
      <strong className={`metric-card__value metric-card__value--${tone}`}>{value}</strong>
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

export function StatusPill({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  return <span className={`status-pill status-pill--${tone}`}>{children}</span>;
}

export function statusTone(value: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  const normalized = value.toUpperCase();
  if (['PAID', 'COMMITTED', 'COMPLETED', 'CONSENTED', 'HEALTHY', 'ACTIVE'].includes(normalized)) return 'success';
  if (['PENDING', 'FOLLOW_UP', 'AWAITING_VERIFICATION', 'OVERDUE'].includes(normalized)) return 'warning';
  if (['FAILED', 'REFUSED', 'DISPUTED', 'OPTED_OUT', 'DEGRADED'].includes(normalized)) return 'danger';
  if (['SCHEDULED', 'PROMISE_TO_PAY', 'DRAFT'].includes(normalized)) return 'info';
  return 'neutral';
}
