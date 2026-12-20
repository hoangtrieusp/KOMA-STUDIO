"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, TrendingUp } from "lucide-react";
import { fetchForecastV2 } from "@/lib/analytics/client";
import type { ForecastResponseV2, WarehouseCode } from "@/lib/analytics/contracts";
import { formatInt, formatVndCompact } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";

interface ForecastPanelProps {
  warehouseCode?: WarehouseCode;
  enabled: boolean;
}

const WAREHOUSE_DISPLAY_NAME: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức (Hub)",
  "HCM-Q1": "Cửa hàng Quận 1",
  "HCM-TD": "Cửa hàng Thủ Đức",
  "HN-CG": "Cửa hàng Cầu Giấy",
};

const STOCK_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  URGENT: { label: "Nhập gấp", badgeClass: "bg-rose-50 text-rose-700 border-rose-200" },
  OUT_OF_STOCK: { label: "Hết hàng", badgeClass: "bg-rose-100 text-rose-900 border-rose-300" },
  WATCH: { label: "Theo dõi", badgeClass: "bg-amber-50 text-amber-800 border-amber-200" },
  HEALTHY: { label: "An toàn", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  OK: { label: "An toàn", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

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

export function ForecastPanel({ warehouseCode, enabled }: ForecastPanelProps) {
  const [data, setData] = useState<ForecastResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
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

    fetchForecastV2({ warehouse_code: warehouseCode, limit: 12 }, controller.signal)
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
  const forecasts = data.top_sku_forecasts ?? [];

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
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-stone-900">
                      {WAREHOUSE_DISPLAY_NAME[wh.warehouse_code] ?? wh.warehouse_name}
                    </p>
                    <span className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-stone-600">
                      {wh.warehouse_code}
                    </span>
                  </div>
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <TrendingUp className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Dự báo nhu cầu 28 ngày &amp; Đề xuất nhập hàng
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Dự báo sức bán theo mô hình AI (khoảng thấp – trung bình – cao) để chủ động đặt hàng trước khi đứt mẫu
            </p>
          </div>
          <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
            {formatInt(forecasts.length)} mã cần chú ý
          </span>
        </div>

        {forecasts.length === 0 ? (
          <p className="mt-4 text-sm text-stone-500">
            Chưa có mã hàng nào cần nhập bổ sung trong phạm vi kho đang chọn.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs text-stone-500">
                  <th className="py-2.5 pr-3 font-medium">Sản phẩm / Mã hàng</th>
                  <th className="px-2.5 py-2.5 font-medium">Kho</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Bán 7 ngày</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Dự báo 28 ngày</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Tồn hiện tại</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">Đủ bán</th>
                  <th className="px-2.5 py-2.5 text-center font-medium">Trạng thái</th>
                  <th className="py-2.5 pl-2.5 text-right font-medium">Đề xuất nhập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {forecasts.map((item) => {
                  const statusInfo = STOCK_STATUS_META[(item.stock_status || "").toUpperCase()] ?? {
                    label: item.stock_status,
                    badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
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
                      <td className="py-3 pr-3">
                        <p className="font-medium text-stone-900">{item.product_name}</p>
                        <p className="font-mono text-xs text-stone-500">
                          {item.sku}
                          {item.color || item.size
                            ? ` · ${[item.color, item.size].filter(Boolean).join(" / ")}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-2.5 py-3 font-mono text-xs text-stone-600">
                        {item.warehouse_code}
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
                      <td className={`px-2.5 py-3 text-right font-mono tabular-nums ${docTone}`}>
                        {doc !== null && doc !== undefined
                          ? `${doc.toFixed(1).replace(".", ",")} ngày`
                          : "—"}
                      </td>
                      <td className="px-2.5 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusInfo.badgeClass}`}
                        >
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="py-3 pl-2.5 text-right">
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
