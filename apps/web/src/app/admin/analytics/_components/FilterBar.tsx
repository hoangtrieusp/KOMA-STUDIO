"use client";

import { RotateCcw } from "lucide-react";
import {
  ANALYTICS_CHANNELS,
  WAREHOUSE_CODES,
  type AnalyticsChannel,
  type AnalyticsQueryFilters,
  type WarehouseCode,
} from "@/lib/analytics/contracts";
import { type AnalyticsPresetDays, todayICT } from "@/lib/analytics/dates";

const PRESETS: ReadonlyArray<{ days: AnalyticsPresetDays; label: string }> = [
  { days: 7, label: "7 ngày" },
  { days: 30, label: "30 ngày" },
  { days: 90, label: "90 ngày" },
  { days: 180, label: "180 ngày" },
  { days: 365, label: "1 năm" },
  { days: 366, label: "Tất cả" },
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
  onPreset: (days: AnalyticsPresetDays) => void;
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
  const maxAllowedDate = todayICT();
  const maxStartDate = filters.end_date && filters.end_date < maxAllowedDate ? filters.end_date : maxAllowedDate;

  return (
    <section
      aria-label="Bộ lọc phân tích"
      className="rounded-2xl border border-stone-200/90 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl bg-stone-100 p-1"
            role="group"
            aria-label="Khoảng thời gian nhanh"
          >
            {PRESETS.map((preset) => {
              const isActive = activeDays === preset.days;
              return (
                <button
                  key={preset.days}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onPreset(preset.days)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-all sm:px-3 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 ${
                    isActive
                      ? "bg-stone-900 text-stone-50 shadow-xs"
                      : "text-stone-600 hover:bg-white/80 hover:text-stone-900"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onReset}
            disabled={isLoading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Đặt lại bộ lọc
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Từ ngày</span>
            <input
              type="date"
              lang="vi"
              value={filters.start_date}
              max={maxStartDate}
              onChange={(e) => onChange({ start_date: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3 text-sm text-stone-900 transition-colors hover:border-stone-300 focus:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Đến ngày</span>
            <input
              type="date"
              lang="vi"
              value={filters.end_date}
              min={filters.start_date}
              max={maxAllowedDate}
              onChange={(e) => onChange({ end_date: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3 text-sm text-stone-900 transition-colors hover:border-stone-300 focus:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Kênh bán</span>
            <select
              value={filters.channel ?? ""}
              onChange={(e) => {
                const val = e.target.value ? (e.target.value as AnalyticsChannel) : undefined;
                if (val === "POS" && filters.warehouse_code === "HUB-HCM") {
                  onChange({ channel: val, warehouse_code: undefined });
                } else {
                  onChange({ channel: val });
                }
              }}
              className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3 text-sm text-stone-900 transition-colors hover:border-stone-300 focus:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              <option value="">Tất cả kênh</option>
              {ANALYTICS_CHANNELS.map((ch) => {
                const isDisabled = ch === "POS" && filters.warehouse_code === "HUB-HCM";
                return (
                  <option key={ch} value={ch} disabled={isDisabled}>
                    {CHANNEL_LABELS[ch]}
                    {isDisabled ? " (không áp dụng cho Kho Tổng)" : ""}
                  </option>
                );
              })}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
            <span>Chi nhánh</span>
            <select
              value={filters.warehouse_code ?? ""}
              onChange={(e) => {
                const val = e.target.value ? (e.target.value as WarehouseCode) : undefined;
                if (val === "HUB-HCM" && filters.channel === "POS") {
                  onChange({ warehouse_code: val, channel: undefined });
                } else {
                  onChange({ warehouse_code: val });
                }
              }}
              className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-stone-50/50 px-3 text-sm text-stone-900 transition-colors hover:border-stone-300 focus:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              <option value="">Tất cả chi nhánh</option>
              {WAREHOUSE_CODES.map((code) => {
                const isDisabled = code === "HUB-HCM" && filters.channel === "POS";
                return (
                  <option key={code} value={code} disabled={isDisabled}>
                    {WAREHOUSE_LABELS[code]}
                    {isDisabled ? " (chỉ xử lý đơn trực tuyến)" : ""}
                  </option>
                );
              })}
            </select>
          </label>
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
