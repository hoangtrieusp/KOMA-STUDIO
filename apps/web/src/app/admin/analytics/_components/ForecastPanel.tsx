"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, TrendingUp } from "lucide-react";
import { fetchForecastV2 } from "@/lib/analytics/client";
import type { AnalyticsQueryFilters, ForecastResponseV2, WarehouseCode } from "@/lib/analytics/contracts";
import { formatInt, formatVndCompact } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ExportButtons } from "./ExportButtons";
import { ProblemBanner } from "./ProblemBanner";

interface ForecastPanelProps {
  filters: AnalyticsQueryFilters;
  warehouseCode?: WarehouseCode;
  enabled: boolean;
}

const WAREHOUSE_DISPLAY_NAME: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Cửa hàng Quận 1",
  "HCM-TD": "Cửa hàng Thủ Đức",
  "HN-CG": "Cửa hàng Cầu Giấy",
};

const WAREHOUSE_SHORT_NAME: Record<string, string> = {
  "HUB-HCM": "Kho Tổng TĐ",
  "HCM-Q1": "CH Quận 1",
  "HCM-TD": "CH Thủ Đức",
  "HN-CG": "CH Cầu Giấy",
};

const STOCK_STATUS_META: Record<string, { label: string; badgeClass: string; priority: number }> = {
  OUT_OF_STOCK: { label: "Hết hàng", badgeClass: "bg-rose-100 text-rose-900 border-rose-300", priority: 0 },
  URGENT: { label: "Nhập gấp", badgeClass: "bg-rose-50 text-rose-700 border-rose-200", priority: 1 },
  WATCH: { label: "Theo dõi", badgeClass: "bg-amber-50 text-amber-800 border-amber-200", priority: 2 },
  HEALTHY: { label: "An toàn", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200", priority: 3 },
  OK: { label: "An toàn", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200", priority: 3 },
  OVERSTOCK: { label: "Tồn cao", badgeClass: "bg-sky-50 text-sky-800 border-sky-200", priority: 4 },
};

type ForecastFilterKey = "actionable" | "urgent" | "watch" | "safe" | "overstock" | "all";

function getStatusPriority(status: string): number {
  return STOCK_STATUS_META[(status || "").toUpperCase()]?.priority ?? 5;
}

function isUrgentStatus(status: string): boolean {
  const s = (status || "").toUpperCase();
  return s === "OUT_OF_STOCK" || s === "URGENT";
}

function isWatchStatus(status: string): boolean {
  return (status || "").toUpperCase() === "WATCH";
}

function isSafeStatus(status: string): boolean {
  const s = (status || "").toUpperCase();
  return s === "HEALTHY" || s === "OK";
}

function isOverstockStatus(status: string): boolean {
  return (status || "").toUpperCase() === "OVERSTOCK";
}

function toProblemDetails(err: unknown): ProblemDetails {
  if (err instanceof AnalyticsApiError) return err.problem;
  return {
    type: "about:blank",
    title: "Lỗi kết nối",
    status: 0,
    detail: err instanceof Error ? err.message : "Không thể tải dữ liệu dự báo nhu cầu.",
    instance: "",
    code: "NETWORK_ERROR",
    request_id: "n/a",
  };
}

export function ForecastPanel({ filters, warehouseCode, enabled }: ForecastPanelProps) {
  const [data, setData] = useState<ForecastResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [statusFilter, setStatusFilter] = useState<ForecastFilterKey>("actionable");
  const seqRef = useRef(0);

  const retry = useCallback(() => setReloadToken((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const seq = ++seqRef.current;

    const startTimer = window.setTimeout(() => {
      if (seq === seqRef.current && !controller.signal.aborted) {
        setIsLoading(true);
        setError(null);
      }
    }, 0);

    fetchForecastV2({ warehouse_code: warehouseCode, limit: 50 }, controller.signal)
      .then((res) => {
        if (seq !== seqRef.current || controller.signal.aborted) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== seqRef.current || controller.signal.aborted || isAbortError(err)) return;
        setError(toProblemDetails(err));
      })
      .finally(() => {
        window.clearTimeout(startTimer);
        if (seq === seqRef.current && !controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      window.clearTimeout(startTimer);
      controller.abort();
    };
  }, [enabled, warehouseCode, reloadToken]);

  if (error && !data) {
    return <ProblemBanner problem={error} onRetry={retry} />;
  }

  if (!data && isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-stone-200" />
          ))}
        </div>
        <div className="h-56 animate-pulse rounded-2xl bg-stone-200" />
      </div>
    );
  }

  if (!data) return null;

  const warehouses = data.warehouse_health ?? [];
  const rawForecasts = data.top_sku_forecasts ?? [];

  const sortedForecasts = [...rawForecasts].sort((a, b) => {
    const pa = getStatusPriority(a.stock_status);
    const pb = getStatusPriority(b.stock_status);
    if (pa !== pb) return pa - pb;
    const da = a.days_of_cover ?? 9999;
    const db = b.days_of_cover ?? 9999;
    if (da !== db) return da - db;
    return b.suggested_reorder_qty - a.suggested_reorder_qty;
  });

  const urgentCount = sortedForecasts.filter((item) => isUrgentStatus(item.stock_status)).length;
  const watchCount = sortedForecasts.filter((item) => isWatchStatus(item.stock_status)).length;
  const safeCount = sortedForecasts.filter((item) => isSafeStatus(item.stock_status)).length;
  const overstockCount = sortedForecasts.filter((item) => isOverstockStatus(item.stock_status)).length;
  const actionableCount = urgentCount + watchCount;

  const visibleForecasts = sortedForecasts.filter((item) => {
    if (statusFilter === "actionable") return isUrgentStatus(item.stock_status) || isWatchStatus(item.stock_status);
    if (statusFilter === "urgent") return isUrgentStatus(item.stock_status);
    if (statusFilter === "watch") return isWatchStatus(item.stock_status);
    if (statusFilter === "safe") return isSafeStatus(item.stock_status);
    if (statusFilter === "overstock") return isOverstockStatus(item.stock_status);
    return true;
  });

  const filterTabs: Array<{ key: ForecastFilterKey; label: string; count: number; tone?: string }> = [
    { key: "actionable", label: "Cần xử lý", count: actionableCount },
    { key: "urgent", label: "Nhập gấp", count: urgentCount, tone: "rose" },
    { key: "watch", label: "Theo dõi", count: watchCount, tone: "amber" },
    { key: "safe", label: "An toàn", count: safeCount, tone: "emerald" },
    ...(overstockCount > 0
      ? [{ key: "overstock" as const, label: "Tồn cao", count: overstockCount, tone: "sky" }]
      : []),
    { key: "all", label: "Tất cả", count: sortedForecasts.length },
  ];

  return (
    <div className={`space-y-6 transition-opacity ${isLoading ? "opacity-60" : "opacity-100"}`}>
      {error ? <ProblemBanner problem={error} onRetry={retry} /> : null}

      {warehouses.length > 0 ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Building2 className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Sức khỏe tồn kho theo điểm bán
            </h2>
            <span className="text-xs text-stone-500">
              Cập nhật trực tiếp theo tồn khả dụng từng kho
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {warehouses.map((wh) => {
              const isSelected = warehouseCode === wh.warehouse_code;
              const hasIssue = wh.stockout_skus > 0 || wh.low_stock_skus > 0;
              return (
                <div
                  key={wh.warehouse_id}
                  className={`rounded-2xl border bg-white p-4 shadow-sm ${
                    isSelected ? "border-stone-900 ring-1 ring-stone-900/10" : "border-stone-200/90"
                  }`}
                >
                  <p className="truncate text-xs font-semibold text-stone-900">
                    {WAREHOUSE_DISPLAY_NAME[wh.warehouse_code] ?? wh.warehouse_name}
                  </p>
                  <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-stone-900">
                    {formatVndCompact(wh.inventory_value_vnd)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="text-stone-500">{formatInt(wh.total_skus)} mã hàng</span>
                    {hasIssue ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        {wh.stockout_skus > 0 ? `${wh.stockout_skus} hết · ` : ""}
                        {wh.low_stock_skus} sắp hết
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        Đủ hàng
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <TrendingUp className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Dự báo nhu cầu nhập hàng (28 ngày)
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Ưu tiên xếp hàng cần nhập gấp lên đầu · Mặc định ẩn nhóm An toàn để tập trung xử lý
            </p>
          </div>
          <ExportButtons filters={filters} mode="po" compact />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-stone-100 p-1"
            role="group"
            aria-label="Lọc theo trạng thái tồn kho"
          >
            {filterTabs.map((tab) => {
              const isActive = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setStatusFilter(tab.key)}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-stone-900 text-white shadow-xs"
                      : "text-stone-600 hover:bg-white/80 hover:text-stone-900"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[11px] tabular-nums ${
                      isActive
                        ? "bg-white/20 text-white"
                        : tab.tone === "rose" && tab.count > 0
                          ? "bg-rose-100 text-rose-700"
                          : tab.tone === "amber" && tab.count > 0
                            ? "bg-amber-100 text-amber-800"
                            : "bg-stone-200/80 text-stone-700"
                    }`}
                  >
                    {formatInt(tab.count)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {visibleForecasts.length === 0 ? (
          <div className="mt-4 rounded-xl border border-stone-100 bg-stone-50/70 px-4 py-6 text-center text-sm text-stone-600">
            {statusFilter === "actionable" && safeCount > 0 ? (
              <>
                Không có mã hàng nào cần nhập gấp hoặc theo dõi trong kho đang chọn.{" "}
                <button
                  type="button"
                  onClick={() => setStatusFilter("safe")}
                  className="font-medium text-stone-900 underline underline-offset-2"
                >
                  Xem {formatInt(safeCount)} mã đang an toàn
                </button>
              </>
            ) : (
              "Không có mã hàng nào thuộc trạng thái đang chọn."
            )}
          </div>
        ) : (
          <div className="mt-4 max-h-[420px] overflow-auto rounded-xl border border-stone-100">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-stone-50/95 backdrop-blur-xs">
                <tr className="border-b border-stone-200 text-xs text-stone-500">
                  <th className="py-2.5 pl-3 pr-3 font-medium">Trạng thái</th>
                  <th className="px-2.5 py-2.5 font-medium">Sản phẩm / Mã hàng</th>
                  <th className="px-2.5 py-2.5 font-medium">Kho</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Bán 7 ngày</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Dự báo 28 ngày</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Tồn hiện tại</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Đủ bán</th>
                  <th className="py-2.5 pl-2.5 pr-3 text-right font-medium">Đề xuất nhập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {visibleForecasts.map((item) => {
                  const statusInfo = STOCK_STATUS_META[(item.stock_status || "").toUpperCase()] ?? {
                    label: item.stock_status,
                    badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
                    priority: 4,
                  };
                  const doc = item.days_of_cover;
                  const docTone =
                    doc !== null && doc !== undefined && doc <= 7
                      ? "text-rose-700 font-semibold"
                      : doc !== null && doc !== undefined && doc <= 14
                        ? "text-amber-700 font-semibold"
                        : "text-stone-700";

                  return (
                    <tr
                      key={`${item.variant_id}-${item.warehouse_id}`}
                      className="transition-colors hover:bg-stone-50/80"
                    >
                      <td className="py-3 pl-3 pr-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusInfo.badgeClass}`}
                        >
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="px-2.5 py-3">
                        <p className="font-medium text-stone-900">{item.product_name}</p>
                        <p className="font-mono text-xs text-stone-500">
                          {item.sku}
                          {item.color || item.size
                            ? ` · ${[item.color, item.size].filter(Boolean).join(" / ")}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-2.5 py-3 whitespace-nowrap text-xs text-stone-700">
                        {WAREHOUSE_SHORT_NAME[item.warehouse_code] ?? item.warehouse_code}
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums text-stone-700">
                        {formatInt(item.units_sold_7d)}
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums">
                        <span className="font-semibold text-stone-900">
                          {formatInt(item.forecast_28d_q50)}
                        </span>
                        <span className="block text-[11px] text-stone-400">
                          {formatInt(item.forecast_28d_q10)}–{formatInt(item.forecast_28d_q90)}
                        </span>
                      </td>
                      <td className="px-2.5 py-3 text-right font-mono tabular-nums text-stone-800">
                        {formatInt(item.available_qty)}
                      </td>
                      <td className={`px-2.5 py-3 text-right font-mono tabular-nums whitespace-nowrap ${docTone}`}>
                        {doc !== null && doc !== undefined
                          ? `${doc.toFixed(1).replace(".", ",")} ngày`
                          : "—"}
                      </td>
                      <td className="py-3 pl-2.5 pr-3 text-right">
                        {item.suggested_reorder_qty > 0 ? (
                          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-700">
                            +{formatInt(item.suggested_reorder_qty)}
                          </span>
                        ) : (
                          <span className="text-xs text-stone-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
