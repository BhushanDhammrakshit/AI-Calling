export function formatPaymentRate(counts: Record<string, number>) {
  const paid = counts.PAID ?? 0;
  const resolved = paid + (counts.MISSED ?? 0);
  return resolved ? Math.round(paid * 100 / resolved) + '%' : '\u2014';
}
