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
  defaultAnalyticsAnchorDate,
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

export function useAnalyticsFilters(
  lockedWarehouseCode?: WarehouseCode,
): UseAnalyticsFiltersResult {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const filters = useMemo<AnalyticsQueryFilters>(() => {
    const defaults = presetToDateWindow(90, defaultAnalyticsAnchorDate());
    const rawStart = searchParams.get("start_date");
    const rawEnd = searchParams.get("end_date");
    const rawChannel = searchParams.get("channel");
    const rawWarehouse = searchParams.get("warehouse_code");
    const rawTab = searchParams.get("tab");

    const start_date = isValidIsoDate(rawStart) ? rawStart : defaults.start_date;
    const end_date = isValidIsoDate(rawEnd) ? rawEnd : defaults.end_date;
    const warehouse_code: WarehouseCode | undefined =
      lockedWarehouseCode ?? (isWarehouseCode(rawWarehouse) ? rawWarehouse : undefined);
    let channel: AnalyticsChannel | undefined = isAnalyticsChannel(rawChannel)
      ? rawChannel
      : undefined;
    if (warehouse_code === "HUB-HCM" && channel === "POS") {
      channel = undefined;
    }
    const tab: AnalyticsTab = isAnalyticsTab(rawTab) ? rawTab : "overview";

    return { start_date, end_date, channel, warehouse_code, tab };
  }, [searchParams, lockedWarehouseCode]);

  const validation = useMemo(
    () => validateDateWindow(filters.start_date, filters.end_date),
    [filters.start_date, filters.end_date],
  );

  const pushFilters = useCallback(
    (next: AnalyticsQueryFilters) => {
      const effectiveWarehouse = lockedWarehouseCode ?? next.warehouse_code;
      const effectiveChannel =
        effectiveWarehouse === "HUB-HCM" && next.channel === "POS" ? undefined : next.channel;
      const params = new URLSearchParams();
      params.set("start_date", next.start_date);
      params.set("end_date", next.end_date);
      if (effectiveChannel) params.set("channel", effectiveChannel);
      if (effectiveWarehouse) params.set("warehouse_code", effectiveWarehouse);
      if (next.tab !== "overview") params.set("tab", next.tab);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, lockedWarehouseCode],
  );

  const setFilters = useCallback(
    (patch: Partial<AnalyticsQueryFilters>) => {
      pushFilters({
        ...filters,
        ...patch,
        warehouse_code: lockedWarehouseCode ?? ("warehouse_code" in patch ? patch.warehouse_code : filters.warehouse_code),
      });
    },
    [filters, pushFilters, lockedWarehouseCode],
  );

  const applyPreset = useCallback(
    (days: AnalyticsPresetDays) => {
      const window = presetToDateWindow(days, defaultAnalyticsAnchorDate());
      pushFilters({ ...filters, ...window });
    },
    [filters, pushFilters],
  );

  const resetFilters = useCallback(() => {
    const window = presetToDateWindow(90, defaultAnalyticsAnchorDate());
    pushFilters({
      start_date: window.start_date,
      end_date: window.end_date,
      channel: undefined,
      warehouse_code: lockedWarehouseCode,
      tab: filters.tab,
    });
  }, [filters.tab, pushFilters, lockedWarehouseCode]);

  return {
    filters,
    validationError: validation.valid ? null : validation.error,
    activeDays: validation.days,
    setFilters,
    applyPreset,
    resetFilters,
  };
}
