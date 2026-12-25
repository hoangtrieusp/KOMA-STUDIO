"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Layers, Search, Truck } from "lucide-react";
import {
  AGING_BUCKET_KEYS,
  type AgingBucketKey,
  type AnalyticsQueryFilters,
  getDeadStockRowKey,
} from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd } from "@/lib/analytics/format";
import type { DeadStockState } from "../_hooks/useDeadStockCursor";
import { ExportButtons } from "./ExportButtons";
import { ProblemBanner } from "./ProblemBanner";

interface DeadStockPanelProps {
  filters: AnalyticsQueryFilters;
  state: DeadStockState;
  onRetryInitial: () => void;
  onLoadMore: () => void;
}

const WAREHOUSE_SHORT_NAME: Record<string, string> = {
  "HUB-HCM": "Kho Tổng TĐ",
  "HCM-Q1": "CH Quận 1",
  "HCM-TD": "CH Thủ Đức",
  "HN-CG": "CH Cầu Giấy",
};

const BUCKET_META: Record<
  AgingBucketKey,
  { label: string; hint: string; barClass: string; dotClass: string; cardClass: string; textClass: string }
> = {
  "30_59d": {
    label: "30–59 ngày",
    hint: "Mới chậm luân chuyển",
    barClass: "bg-stone-500",
    dotClass: "bg-stone-500",
    cardClass: "border-stone-200 bg-stone-50/60",
    textClass: "text-stone-800",
  },
  "60_89d": {
    label: "60–89 ngày",
    hint: "Nên chạy ưu đãi nhẹ",
    barClass: "bg-amber-400",
    dotClass: "bg-amber-400",
    cardClass: "border-amber-200/80 bg-amber-50/50",
    textClass: "text-amber-900",
  },
  "90_119d": {
    label: "90–119 ngày",
    hint: "Cần đẩy xả tồn",
    barClass: "bg-orange-500",
    dotClass: "bg-orange-500",
    cardClass: "border-orange-200/80 bg-orange-50/50",
    textClass: "text-orange-900",
  },
  "120d_plus": {
    label: "120+ ngày",
    hint: "Tồn rất lâu, ưu tiên xử lý",
    barClass: "bg-rose-600",
    dotClass: "bg-rose-600",
    cardClass: "border-rose-200/80 bg-rose-50/60",
    textClass: "text-rose-900",
  },
};

export function DeadStockPanel({
  filters,
  state,
  onRetryInitial,
  onLoadMore,
}: DeadStockPanelProps) {
  const [showAllTransfers, setShowAllTransfers] = useState(false);
  const [showAllBrokenSizes, setShowAllBrokenSizes] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  if (state.status === "error" && state.error) {
    return <ProblemBanner problem={state.error} onRetry={onRetryInitial} retryLabel="Tải lại trang 1" />;
  }

  if (state.status === "idle" || state.status === "loading_initial") {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-stone-200" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-stone-200" />
      </div>
    );
  }

  const totalBucketCount = AGING_BUCKET_KEYS.reduce(
    (acc, key) => acc + (state.agingBuckets[key] ?? 0),
    0,
  );
  const pctDenominator = Math.max(totalBucketCount, state.totalDeadSkus, 1);
  const isMalformedCursor = state.error?.status === 400;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Mặt hàng tồn chậm theo kho</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(state.totalDeadSkus)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Tính riêng theo từng phân loại và từng kho</p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Tổng sản phẩm tồn</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(state.totalDeadUnits)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Cơ hội điều chuyển: {formatInt(state.transferOpportunities.length)}</p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Vốn đọng (giá vốn)</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-rose-700">
            {formatVnd(state.tiedCapitalVnd)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Thiếu kích cỡ: {formatInt(state.brokenSizeRuns.length)} dòng sản phẩm</p>
        </div>
      </div>

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Phân bổ thời gian tồn kho</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Tỷ trọng các mặt hàng tồn chậm theo số ngày nằm kho
            </p>
          </div>
          <span className="text-xs text-stone-500">
            Tổng <strong className="font-mono tabular-nums text-stone-900">{formatInt(pctDenominator)}</strong> mặt hàng
          </span>
        </div>

        <div
          className="mt-4 flex h-6 w-full gap-0.5 overflow-hidden rounded-xl bg-stone-100 p-0.5"
          role="img"
          aria-label="Thanh phân bổ 4 nhóm tuổi tồn kho"
        >
          {AGING_BUCKET_KEYS.map((key) => {
            const count = state.agingBuckets[key] ?? 0;
            const pct = (count / pctDenominator) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={key}
                className={`flex items-center justify-center rounded-lg text-[11px] font-semibold text-white transition-all ${BUCKET_META[key].barClass}`}
                style={{ width: `${pct}%` }}
                title={`${BUCKET_META[key].label}: ${formatInt(count)} (${formatPct(pct)})`}
              >
                {pct >= 10 ? `${Math.round(pct)}%` : null}
              </div>
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {AGING_BUCKET_KEYS.map((key) => {
            const meta = BUCKET_META[key];
            const count = state.agingBuckets[key] ?? 0;
            const pct = (count / pctDenominator) * 100;
            return (
              <div
                key={key}
                className={`rounded-xl border p-3.5 ${meta.cardClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                    <span className={`h-2.5 w-2.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
                    {meta.label}
                  </span>
                  <span className={`font-mono text-xs font-semibold tabular-nums ${meta.textClass}`}>
                    {formatPct(pct)}
                  </span>
                </div>
                <p className={`mt-2 font-mono text-xl font-semibold tabular-nums ${meta.textClass}`}>
                  {formatInt(count)}
                  <span className="ml-1 font-sans text-xs font-normal text-stone-500">mặt hàng</span>
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">{meta.hint}</p>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                <Truck className="h-4 w-4 text-stone-700" aria-hidden="true" />
                Đề xuất điều chuyển giữa các kho
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Chuyển hàng từ kho đang dư sang điểm bán sắp hết hàng
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                {formatInt(state.transferOpportunities.length)} đề xuất
              </span>
              <ExportButtons filters={filters} mode="transfers" compact />
            </div>
          </div>

          {state.transferOpportunities.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">
              Chưa có đề xuất điều chuyển nội bộ nào trong phạm vi kho hiện tại.
            </p>
          ) : (
            <>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 pr-2 font-medium">Sản phẩm</th>
                      <th className="px-2 py-2 font-medium">Luồng chuyển</th>
                      <th className="px-2 py-2 text-right font-medium">Đề xuất</th>
                      <th className="py-2 pl-2 text-right font-medium">Xử lý</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {(showAllTransfers
                      ? state.transferOpportunities
                      : state.transferOpportunities.slice(0, 6)
                    ).map((opp) => (
                      <tr
                        key={`${opp.variant_id}-${opp.donor_warehouse_code}-${opp.receiver_warehouse_code}`}
                        className="hover:bg-stone-50/80"
                      >
                        <td className="py-2.5 pr-2">
                          <p className="font-medium text-stone-900">{opp.product_name}</p>
                          <p className="font-mono text-[11px] text-stone-500">
                            {opp.sku}
                            {opp.color || opp.size
                              ? ` · ${[opp.color, opp.size].filter(Boolean).join(" / ")}`
                              : ""}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-stone-700">
                            <span className="rounded bg-stone-100 px-1.5 py-0.5 font-medium">
                              {WAREHOUSE_SHORT_NAME[opp.donor_warehouse_code] ?? opp.donor_warehouse_code} ({opp.donor_available})
                            </span>
                            <ArrowRight className="h-3 w-3 text-stone-400" aria-hidden="true" />
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-900">
                              {WAREHOUSE_SHORT_NAME[opp.receiver_warehouse_code] ?? opp.receiver_warehouse_code} ({opp.receiver_available})
                            </span>
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono font-semibold tabular-nums text-emerald-700">
                            +{formatInt(opp.suggested_transfer_qty)}
                          </span>
                        </td>
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          <Link
                            href={`/admin/inventory?action=transfer&variant_id=${encodeURIComponent(opp.variant_id)}&sku=${encodeURIComponent(opp.sku)}&from=${encodeURIComponent(opp.donor_warehouse_code)}&to=${encodeURIComponent(opp.receiver_warehouse_code)}&qty=${opp.suggested_transfer_qty}`}
                            className="inline-flex min-h-[30px] items-center rounded-lg border border-stone-900 bg-stone-900 px-2.5 text-[11px] font-medium text-white hover:bg-stone-800"
                          >
                            Điều chuyển
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {state.transferOpportunities.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAllTransfers((v) => !v)}
                  className="mt-3 text-xs font-medium text-stone-700 underline underline-offset-2 hover:text-stone-900"
                >
                  {showAllTransfers
                    ? "Thu gọn danh sách"
                    : `Xem tất cả ${formatInt(state.transferOpportunities.length)} đề xuất`}
                </button>
              ) : null}
            </>
          )}
        </section>

        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
                <Layers className="h-4 w-4 text-stone-700" aria-hidden="true" />
                Sản phẩm lẻ size
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Dòng hàng còn tồn nhưng bị khuyết kích cỡ phổ biến
              </p>
            </div>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
              {formatInt(state.brokenSizeRuns.length)} dòng hàng
            </span>
          </div>

          {state.brokenSizeRuns.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">
              Các dòng sản phẩm hiện đủ kích cỡ trong phạm vi kho đang chọn.
            </p>
          ) : (
            <>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 pr-2 font-medium">Sản phẩm</th>
                      <th className="px-2 py-2 text-right font-medium">Tồn theo kích cỡ</th>
                      <th className="py-2 pl-2 text-right font-medium">Xử lý</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {(showAllBrokenSizes
                      ? state.brokenSizeRuns
                      : state.brokenSizeRuns.slice(0, 6)
                    ).map((run) => (
                      <tr
                        key={`${run.product_id}-${run.color ?? ""}-${run.warehouse_code}`}
                        className="hover:bg-stone-50/80"
                      >
                        <td className="py-2.5 pr-2">
                          <p className="font-medium text-stone-900">{run.product_name}</p>
                          <p className="text-[11px] text-stone-500">
                            {WAREHOUSE_SHORT_NAME[run.warehouse_code] ?? run.warehouse_code}
                            {run.color ? ` · Màu ${run.color}` : ""} · Thiếu{" "}
                            <strong className="text-amber-800">
                              {run.low_or_oos_sizes}/{run.total_sizes}
                            </strong>{" "}
                            cỡ
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {(run.size_breakdown ?? []).map((sb) => {
                              const statusUpper = (sb.status || "").toUpperCase();
                              const pillTone =
                                statusUpper === "OOS" || sb.available === 0
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : statusUpper === "LOW"
                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                    : "bg-stone-50 text-stone-700 border-stone-200";
                              return (
                                <span
                                  key={sb.size}
                                  className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${pillTone}`}
                                >
                                  <span className="font-semibold">{sb.size}</span>: {sb.available}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          <Link
                            href={`/admin/inventory?warehouse=${encodeURIComponent(run.warehouse_code)}&low_stock=1`}
                            className="inline-flex min-h-[30px] items-center rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
                          >
                            Bổ sung
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {state.brokenSizeRuns.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAllBrokenSizes((v) => !v)}
                  className="mt-3 text-xs font-medium text-stone-700 underline underline-offset-2 hover:text-stone-900"
                >
                  {showAllBrokenSizes
                    ? "Thu gọn danh sách"
                    : `Xem tất cả ${formatInt(state.brokenSizeRuns.length)} dòng hàng`}
                </button>
              ) : null}
            </>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Danh sách hàng tồn chậm đọng vốn</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Sắp xếp theo vốn đọng cao nhất · Cuộn trực tiếp trong bảng hoặc bấm tải thêm khi cần xem tiếp
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã hoặc tên sản phẩm..."
                className="min-h-[34px] w-56 rounded-xl border border-stone-200 bg-stone-50/70 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-400 focus:bg-white focus:outline-none"
              />
            </label>
            <p className="text-xs text-stone-600">
              Đang xem <span className="font-mono font-semibold tabular-nums">{formatInt(state.items.length)}</span> /{" "}
              <span className="font-mono font-semibold tabular-nums">{formatInt(state.totalDeadSkus)}</span> mặt hàng
            </p>
          </div>
        </div>

        <div className="mt-4 max-h-[440px] overflow-auto rounded-xl border border-stone-100">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-stone-50/95 backdrop-blur-xs">
              <tr className="border-b border-stone-200 text-xs text-stone-500">
                <th className="py-2.5 pl-3 pr-3 font-medium">Mã hàng</th>
                <th className="px-3 py-2.5 font-medium">Sản phẩm</th>
                <th className="px-3 py-2.5 font-medium">Kho</th>
                <th className="px-3 py-2.5 text-right font-medium">Tồn kho</th>
                <th className="px-3 py-2.5 text-right font-medium">Giá vốn</th>
                <th className="py-2.5 pl-3 pr-3 text-right font-medium">Vốn đọng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 bg-white">
              {state.items
                .filter((item) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.sku.toLowerCase().includes(q) ||
                    item.product_name.toLowerCase().includes(q) ||
                    (item.color ?? "").toLowerCase().includes(q)
                  );
                })
                .map((item) => (
                  <tr key={getDeadStockRowKey(item)} className="hover:bg-stone-50">
                    <td className="py-2.5 pl-3 pr-3 font-mono text-xs text-stone-700">{item.sku}</td>
                    <td className="px-3 py-2.5 text-stone-900">
                      {item.product_name}
                      {(item.size || item.color) ? (
                        <span className="ml-1.5 text-xs text-stone-500">
                          ({[item.color, item.size].filter(Boolean).join(" / ")})
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-xs text-stone-700">
                      {WAREHOUSE_SHORT_NAME[item.warehouse_code] ?? item.warehouse_code}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                      {formatInt(item.available_qty)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                      {formatVnd(item.unit_cost_vnd)}
                    </td>
                    <td className="py-2.5 pl-3 pr-3 text-right font-mono font-medium tabular-nums text-stone-900">
                      {formatVnd(item.tied_capital_vnd)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {state.status === "error_more" && state.error ? (
          <div className="mt-4">
            <ProblemBanner
              problem={state.error}
              onRetry={isMalformedCursor ? onRetryInitial : onLoadMore}
              retryLabel={isMalformedCursor ? "Quay về trang 1" : "Thử tải thêm lại"}
            />
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
          <p className="text-xs text-stone-500">
            {state.hasMore
              ? `Còn ${formatInt(Math.max(0, state.totalDeadSkus - state.items.length))} mặt hàng chưa tải`
              : "Đã hiển thị toàn bộ dữ liệu trong phạm vi lọc hiện tại."}
          </p>
          {state.hasMore ? (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={state.status === "loading_more"}
              className="min-h-[40px] rounded-xl bg-stone-900 px-5 text-xs font-medium text-stone-50 transition-colors hover:bg-stone-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              {state.status === "loading_more" ? "Đang tải thêm…" : "Tải thêm hàng tồn chậm"}
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
