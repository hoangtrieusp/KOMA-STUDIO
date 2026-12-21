/**
 * Strict integer VND & percentage formatters for KOMA STUDIO Analytics BI.
 * Avoids floating-point drift and guarantees consistent vi-VN output across SSR/CSR.
 */

const VND_FORMATTER = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

const INT_FORMATTER = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 0,
});

export function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return VND_FORMATTER.format(Math.trunc(value));
}

export function formatVndCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(value));
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2).replace(".", ",")} tỷ`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace(".", ",")} tr`;
  if (abs >= 1_000) return `${sign}${INT_FORMATTER.format(abs)} ₫`;
  return `${sign}${INT_FORMATTER.format(abs)} ₫`;
}

export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return INT_FORMATTER.format(Math.trunc(value));
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits).replace(".", ",")}%`;
}

export function formatDateVi(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function assertVndInteger(label: string, value: number): void {
  if (process.env.NODE_ENV !== "production" && !Number.isInteger(value)) {
    console.warn(`[analytics/contracts] Non-integer VND for ${label}: ${value}`);
  }
}
