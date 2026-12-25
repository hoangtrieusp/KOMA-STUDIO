"use client";

import type { AnalyticsChannel, AnalyticsTab, WarehouseCode } from "@/lib/analytics/contracts";
import { useAnalyticsFilters } from "../_hooks/useAnalyticsFilters";
import { useDeadStockCursor } from "../_hooks/useDeadStockCursor";
import { useOverviewData } from "../_hooks/useOverviewData";
import { DeadStockPanel } from "./DeadStockPanel";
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
  const showFilterBar = overviewEnabled || merchandisingEnabled || growthEnabled;
  const scopeHint = merchandisingEnabled
    ? "Mục Tồn kho áp dụng bộ lọc Chi nhánh theo tồn khả dụng hiện tại (không lọc theo khoảng ngày hay kênh bán)."
    : growthEnabled
      ? "Mục Kênh bán áp dụng khoảng ngày Từ ngày – Đến ngày trên dữ liệu hành vi website."
      : null;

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
      </header>

      <nav
        role="tablist"
        aria-label="Chuyển mục phân tích"
        className="flex flex-wrap gap-2 border-b border-stone-200 pb-2"
      >
        {TABS.map((tab) => {
          const isActive = filters.tab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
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

      {showFilterBar ? (
        <div className="space-y-2">
          <FilterBar
            filters={filters}
            activeDays={activeDays}
            validationError={validationError}
            isLoading={
              overviewEnabled ? overview.isLoading : deadStock.state.status === "loading_initial"
            }
            lockedWarehouseCode={lockedWarehouseCode}
            onChange={setFilters}
            onPreset={applyPreset}
            onReset={resetFilters}
          />
          {scopeHint ? (
            <p className="px-1 text-xs text-stone-500">{scopeHint}</p>
          ) : null}
        </div>
      ) : (
        <p className="rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-600 shadow-2xs">
          {vocEnabled
            ? "Mục Đánh giá tổng hợp toàn bộ cảm nhận khách hàng và cảnh báo chất lượng trên hệ thống theo thời gian thực."
            : "Mục Cảnh báo hiển thị các tín hiệu rủi ro đơn hàng, gian lận và tình trạng vận hành toàn hệ thống theo thời gian thực."}
        </p>
      )}

      {merchandisingEnabled ? (
        <div className="space-y-6">
          <ForecastPanel
            filters={filters}
            warehouseCode={filters.warehouse_code}
            enabled={merchandisingEnabled}
          />
          <DeadStockPanel
            filters={filters}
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
          lockedWarehouseCode={lockedWarehouseCode}
          isLoading={overview.isLoading}
          isColdStart={overview.isColdStart}
          error={overview.error}
          onRetry={overview.retry}
          onToggleChannel={(channel: AnalyticsChannel) => {
            if (filters.channel === channel) {
              setFilters({ channel: undefined });
              return;
            }
            const nextWarehouse = lockedWarehouseCode
              ? lockedWarehouseCode
              : channel === "POS" && filters.warehouse_code === "HUB-HCM"
                ? undefined
                : channel !== "POS" &&
                    filters.warehouse_code &&
                    filters.warehouse_code !== "HUB-HCM"
                  ? undefined
                  : filters.warehouse_code;
            setFilters({ channel, warehouse_code: nextWarehouse });
          }}
          onToggleWarehouse={(warehouse: WarehouseCode) => {
            if (lockedWarehouseCode) return;
            if (filters.warehouse_code === warehouse) {
              setFilters({ warehouse_code: undefined });
              return;
            }
            const nextChannel =
              warehouse === "HUB-HCM" && filters.channel === "POS"
                ? undefined
                : warehouse !== "HUB-HCM" && filters.channel && filters.channel !== "POS"
                  ? undefined
                  : filters.channel;
            setFilters({ warehouse_code: warehouse, channel: nextChannel });
          }}
          onClearCrossFilters={() =>
            setFilters({
              channel: undefined,
              warehouse_code: lockedWarehouseCode,
            })
          }
        />
      )}
    </div>
  );
}
