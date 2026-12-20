"use client";

import {
  ANALYTICS_CHANNELS,
  WAREHOUSE_CODES,
  type AnalyticsChannel,
  type AnalyticsQueryFilters,
  type WarehouseCode,
} from "@/lib/analytics/contracts";

const PRESETS: ReadonlyArray<{ days: 7 | 30 | 90 | 180 | 365; label: string }> = [
  { days: 7, label: "7 ngày" },
  { days: 30, label: "30 ngày" },
  { days: 90, label: "90 ngày" },
  { days: 180, label: "180 ngày" },
  { days: 365, label: "365 ngày" },
];

const WAREHOUSE_LABELS: Record<WarehouseCode, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Cửa hàng Quận 1",
  "HCM-TD": "Cửa hàng Thủ Đức",
  "HN-CG": "Cửa hàng Cầu Giấy",
};

const CHANNEL_LABELS: Record<AnalyticsChannel, string> = {
  WEB: "Website",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
  POS: "Bán tại cửa hàng",
};

interface FilterBarProps {
  filters: AnalyticsQueryFilters;
  activeDays: number;
  validationError: string | null;
  isLoading?: boolean;
  onChange: (patch: Partial<AnalyticsQueryFilters>) => void;
  onPreset: (days: 7 | 30 | 90 | 180 | 365) => void;
  onReset: () => void;
}

export function FilterBar({
  filters,
  activeDays,
  validationError,
  isLoading = false,
  onChange,
  onPreset,
  onReset,
}: FilterBarProps) {
  return (
    <section
      aria-label="Bộ lọc phân tích"
      className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Khoảng thời gian nhanh">
          {PRESETS.map((preset) => {
            const isActive = activeDays === preset.days;
            return (
              <button
                key={preset.days}
                type="button"
                aria-pressed={isActive}
                onClick={() => onPreset(preset.days)}
                className={`min-h-[44px] rounded-xl px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 ${
                  isActive
                    ? "bg-stone-900 text-stone-50"
                    : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Từ ngày</span>
            <input
              type="date"
              value={filters.start_date}
              max={filters.end_date}
              onChange={(e) => onChange({ start_date: e.target.value })}
              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Đến ngày</span>
            <input
              type="date"
              value={filters.end_date}
              min={filters.start_date}
              onChange={(e) => onChange({ end_date: e.target.value })}
              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Kênh bán</span>
            <select
              value={filters.channel ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                onChange({ channel: val ? (val as AnalyticsChannel) : undefined });
              }}
              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              <option value="">Tất cả kênh</option>
              {ANALYTICS_CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {CHANNEL_LABELS[ch]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Kho / Cửa hàng</span>
            <select
              value={filters.warehouse_code ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                onChange({ warehouse_code: val ? (val as WarehouseCode) : undefined });
              }}
              className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              <option value="">Tất cả kho</option>
              {WAREHOUSE_CODES.map((code) => (
                <option key={code} value={code}>
                  {WAREHOUSE_LABELS[code]} ({code})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onReset}
            disabled={isLoading}
            className="min-h-[44px] rounded-xl border border-stone-300 bg-stone-50 px-3.5 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
          >
            Đặt lại
          </button>
        </div>
      </div>

      {validationError ? (
        <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
          {validationError}
        </p>
      ) : null}
    </section>
  );
}
