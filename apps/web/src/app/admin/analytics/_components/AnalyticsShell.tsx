"use client";

import type { AnalyticsTab, WarehouseCode } from "@/lib/analytics/contracts";
import { useAnalyticsFilters } from "../_hooks/useAnalyticsFilters";
import { useDeadStockCursor } from "../_hooks/useDeadStockCursor";
import { useOverviewData } from "../_hooks/useOverviewData";
import { DeadStockPanel } from "./DeadStockPanel";
import { ExportButtons } from "./ExportButtons";
import { FilterBar } from "./FilterBar";
import { ForecastPanel } from "./ForecastPanel";
import { GrowthTab } from "./GrowthTab";
import { OverviewTab } from "./OverviewTab";
import { RiskTab } from "./RiskTab";
import { VocQcTab } from "./VocQcTab";

const TABS: ReadonlyArray<{ id: AnalyticsTab; label: string }> = [
  { id: "overview", label: "Tổng quan" },
  { id: "merchandising", label: "Tồn kho" },
  { id: "growth", label: "Kênh bán" },
  { id: "voc", label: "Đánh giá" },
  { id: "risk", label: "Cảnh báo" },
];

interface AnalyticsShellProps {
  lockedWarehouseCode?: WarehouseCode;
}

export function AnalyticsShell({ lockedWarehouseCode }: AnalyticsShellProps) {
  const { filters, validationError, activeDays, setFilters, applyPreset, resetFilters } =
    useAnalyticsFilters(lockedWarehouseCode);

  const overviewEnabled = filters.tab === "overview";
  const merchandisingEnabled = filters.tab === "merchandising";
  const growthEnabled = filters.tab === "growth";
  const vocEnabled = filters.tab === "voc";
  const riskEnabled = filters.tab === "risk";

  const overview = useOverviewData(filters, overviewEnabled, validationError);
  const deadStock = useDeadStockCursor(filters.warehouse_code, merchandisingEnabled, 20);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-stone-500">
            KOMA STUDIO · Báo cáo quản trị
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
            Tổng quan kinh doanh đa kênh
          </h1>
        </div>
        <ExportButtons filters={filters} />
      </header>

      <FilterBar
        filters={filters}
        activeDays={activeDays}
        validationError={validationError}
        isLoading={overviewEnabled ? overview.isLoading : deadStock.state.status === "loading_initial"}
        lockedWarehouseCode={lockedWarehouseCode}
        onChange={setFilters}
        onPreset={applyPreset}
        onReset={resetFilters}
      />

      <nav
        aria-label="Chuyển mục phân tích"
        className="flex flex-wrap gap-2 border-b border-stone-200 pb-2"
      >
        {TABS.map((tab) => {
          const isActive = filters.tab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => setFilters({ tab: tab.id })}
              className={`min-h-[44px] rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 ${
                isActive
                  ? "bg-stone-900 text-stone-50"
                  : "text-stone-700 hover:bg-stone-200/70"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {merchandisingEnabled ? (
        <div className="space-y-6">
          <ForecastPanel
            warehouseCode={filters.warehouse_code}
            enabled={merchandisingEnabled}
          />
          <DeadStockPanel
            state={deadStock.state}
            onRetryInitial={deadStock.loadInitial}
            onLoadMore={deadStock.loadMore}
          />
        </div>
      ) : growthEnabled ? (
        <GrowthTab
          filters={filters}
          enabled={growthEnabled}
          validationError={validationError}
        />
      ) : vocEnabled ? (
        <VocQcTab enabled={vocEnabled} />
      ) : riskEnabled ? (
        <RiskTab enabled={riskEnabled} />
      ) : (
        <OverviewTab
          data={overview.data}
          filters={filters}
          isLoading={overview.isLoading}
          isColdStart={overview.isColdStart}
          error={overview.error}
          onRetry={overview.retry}
        />
      )}
    </div>
  );
}
