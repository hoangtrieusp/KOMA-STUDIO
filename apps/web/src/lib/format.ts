/**
 * Integer VND currency formatter for KOMA STUDIO (no floating-point drift).
 */

const VND_FORMATTER = new Intl.NumberFormat("vi-VN");

export function formatVnd(amountVnd: number): string {
  const safeInt = Number.isFinite(amountVnd) ? Math.trunc(amountVnd) : 0;
  return `${VND_FORMATTER.format(safeInt)} ₫`;
}
