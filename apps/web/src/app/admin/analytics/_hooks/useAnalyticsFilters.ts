"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  type AnalyticsChannel,
  type AnalyticsQueryFilters,
  type AnalyticsTab,
  type WarehouseCode,
  isAnalyticsChannel,
  isAnalyticsTab,
  isWarehouseCode,
} from "@/lib/analytics/contracts";
import {
  type AnalyticsPresetDays,
  DEFAULT_DATASET_ANCHOR_DATE,
  isValidIsoDate,
  presetToDateWindow,
  validateDateWindow,
} from "@/lib/analytics/dates";

export interface UseAnalyticsFiltersResult {
  filters: AnalyticsQueryFilters;
  validationError: string | null;
  activeDays: number;
  setFilters: (patch: Partial<AnalyticsQueryFilters>) => void;
  applyPreset: (days: AnalyticsPresetDays) => void;
  resetFilters: () => void;
}

export function useAnalyticsFilters(): UseAnalyticsFiltersResult {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const filters = useMemo<AnalyticsQueryFilters>(() => {
    const defaults = presetToDateWindow(90, DEFAULT_DATASET_ANCHOR_DATE);
    const rawStart = searchParams.get("start_date");
    const rawEnd = searchParams.get("end_date");
    const rawChannel = searchParams.get("channel");
    const rawWarehouse = searchParams.get("warehouse_code");
    const rawTab = searchParams.get("tab");

    const start_date = isValidIsoDate(rawStart) ? rawStart : defaults.start_date;
    const end_date = isValidIsoDate(rawEnd) ? rawEnd : defaults.end_date;
    const channel: AnalyticsChannel | undefined = isAnalyticsChannel(rawChannel)
      ? rawChannel
      : undefined;
    const warehouse_code: WarehouseCode | undefined = isWarehouseCode(rawWarehouse)
      ? rawWarehouse
      : undefined;
    const tab: AnalyticsTab = isAnalyticsTab(rawTab) ? rawTab : "overview";

    return { start_date, end_date, channel, warehouse_code, tab };
  }, [searchParams]);

  const validation = useMemo(
    () => validateDateWindow(filters.start_date, filters.end_date),
    [filters.start_date, filters.end_date],
  );

  const pushFilters = useCallback(
    (next: AnalyticsQueryFilters) => {
      const params = new URLSearchParams();
      params.set("start_date", next.start_date);
      params.set("end_date", next.end_date);
      if (next.channel) params.set("channel", next.channel);
      if (next.warehouse_code) params.set("warehouse_code", next.warehouse_code);
      if (next.tab !== "overview") params.set("tab", next.tab);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const setFilters = useCallback(
    (patch: Partial<AnalyticsQueryFilters>) => {
      pushFilters({ ...filters, ...patch });
    },
    [filters, pushFilters],
  );

  const applyPreset = useCallback(
    (days: AnalyticsPresetDays) => {
      const window = presetToDateWindow(days, DEFAULT_DATASET_ANCHOR_DATE);
      pushFilters({ ...filters, ...window });
    },
    [filters, pushFilters],
  );

  const resetFilters = useCallback(() => {
    const window = presetToDateWindow(90, DEFAULT_DATASET_ANCHOR_DATE);
    pushFilters({
      start_date: window.start_date,
      end_date: window.end_date,
      channel: undefined,
      warehouse_code: undefined,
      tab: filters.tab,
    });
  }, [filters.tab, pushFilters]);

  return {
    filters,
    validationError: validation.valid ? null : validation.error,
    activeDays: validation.days,
    setFilters,
    applyPreset,
    resetFilters,
  };
}
