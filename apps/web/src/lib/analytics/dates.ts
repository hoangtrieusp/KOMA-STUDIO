/**
 * Asia/Ho_Chi_Minh (UTC+7) calendar date helpers for KOMA STUDIO Analytics BI.
 * Avoids UTC drift between 00:00 and 06:59 ICT when computing presets.
 */

export const ANALYTICS_TIMEZONE = "Asia/Ho_Chi_Minh";
export const MAX_ANALYTICS_RANGE_DAYS = 366;

/** Dynamic default anchor date (yesterday ICT, ensuring a full completed day without future dates). */
export function defaultAnalyticsAnchorDate(): string {
  return addDaysIso(todayICT(), -1);
}

/** Legacy fallback constant kept for backwards compatibility. */
export const DEFAULT_DATASET_ANCHOR_DATE = "2026-12-26";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const ICT_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: ANALYTICS_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayICT(): string {
  return ICT_DATE_FORMATTER.format(new Date());
}

export function isValidIsoDate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d) + deltaDays * 86_400_000;
  return new Date(utc).toISOString().slice(0, 10);
}

export function diffDaysInclusive(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.floor((endUtc - startUtc) / 86_400_000) + 1;
}

export interface DateWindowValidation {
  valid: boolean;
  days: number;
  error: string | null;
}

export function validateDateWindow(startDate: string, endDate: string): DateWindowValidation {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return {
      valid: false,
      days: 0,
      error: "Định dạng ngày không hợp lệ (cần YYYY-MM-DD).",
    };
  }
  const today = todayICT();
  if (endDate > today || startDate > today) {
    return {
      valid: false,
      days: 0,
      error: "Không thể chọn ngày trong tương lai.",
    };
  }
  const days = diffDaysInclusive(startDate, endDate);
  if (days < 1) {
    return {
      valid: false,
      days,
      error: "Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.",
    };
  }
  if (days > MAX_ANALYTICS_RANGE_DAYS) {
    return {
      valid: false,
      days,
      error: `Khoảng thời gian tối đa là ${MAX_ANALYTICS_RANGE_DAYS} ngày (bạn đang chọn ${days} ngày).`,
    };
  }
  return { valid: true, days, error: null };
}

export type AnalyticsPresetDays = 7 | 30 | 90 | 180 | 365 | 366;

export function presetToDateWindow(
  days: AnalyticsPresetDays,
  anchorDate: string = defaultAnalyticsAnchorDate(),
): { start_date: string; end_date: string } {
  const today = todayICT();
  const safeAnchor =
    isValidIsoDate(anchorDate) && anchorDate <= today ? anchorDate : today;
  return {
    start_date: addDaysIso(safeAnchor, -(days - 1)),
    end_date: safeAnchor,
  };
}
