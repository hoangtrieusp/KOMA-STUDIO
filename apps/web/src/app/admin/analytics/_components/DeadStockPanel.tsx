"use client";

import { AGING_BUCKET_KEYS, type AgingBucketKey, getDeadStockRowKey } from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd } from "@/lib/analytics/format";
import type { DeadStockState } from "../_hooks/useDeadStockCursor";
import { ProblemBanner } from "./ProblemBanner";

interface DeadStockPanelProps {
  state: DeadStockState;
  onRetryInitial: () => void;
  onLoadMore: () => void;
}

const BUCKET_META: Record<AgingBucketKey, { label: string; barClass: string; badgeClass: string }> = {
  "30_59d": { label: "30–59 ngày", barClass: "bg-stone-400", badgeClass: "bg-stone-100 text-stone-800" },
  "60_89d": { label: "60–89 ngày", barClass: "bg-amber-400", badgeClass: "bg-amber-50 text-amber-900" },
  "90_119d": { label: "90–119 ngày", barClass: "bg-orange-500", badgeClass: "bg-orange-50 text-orange-900" },
  "120d_plus": { label: "120+ ngày", barClass: "bg-rose-600", badgeClass: "bg-rose-50 text-rose-900" },
};

export function DeadStockPanel({ state, onRetryInitial, onLoadMore }: DeadStockPanelProps) {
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
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Mặt hàng tồn chậm theo kho</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(state.totalDeadSkus)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Tính riêng theo từng phân loại và từng kho</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Tổng sản phẩm tồn</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(state.totalDeadUnits)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Cơ hội điều chuyển: {formatInt(state.transferOpportunities.length)}</p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-rose-700">Vốn đọng (giá vốn)</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatVnd(state.tiedCapitalVnd)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Thiếu kích cỡ: {formatInt(state.brokenSizeRuns.length)} dòng sản phẩm</p>
        </div>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-stone-900">Phân bổ thời gian tồn kho</h2>
        <div
          className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-stone-100"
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
                className={BUCKET_META[key].barClass}
                style={{ width: `${pct}%` }}
                title={`${BUCKET_META[key].label}: ${formatInt(count)} (${formatPct(pct)})`}
              />
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {AGING_BUCKET_KEYS.map((key) => {
            const count = state.agingBuckets[key] ?? 0;
            const pct = (count / pctDenominator) * 100;
            return (
              <span
                key={key}
                className={`rounded-full px-3 py-1 text-xs font-medium ${BUCKET_META[key].badgeClass}`}
              >
                {BUCKET_META[key].label}: <span className="font-mono tabular-nums">{formatInt(count)}</span> ({formatPct(pct)})
              </span>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-stone-900">Danh sách hàng tồn chậm đọng vốn</h2>
          <p className="text-xs text-stone-600">
            Đang hiển thị <span className="font-mono font-semibold tabular-nums">{formatInt(state.items.length)}</span> /{" "}
            <span className="font-mono font-semibold tabular-nums">{formatInt(state.totalDeadSkus)}</span> mặt hàng theo kho
          </p>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                <th className="py-2.5 pr-3 font-medium">Mã hàng</th>
                <th className="px-3 py-2.5 font-medium">Sản phẩm</th>
                <th className="px-3 py-2.5 font-medium">Kho</th>
                <th className="px-3 py-2.5 text-right font-medium">Tồn kho</th>
                <th className="px-3 py-2.5 text-right font-medium">Giá vốn</th>
                <th className="py-2.5 pl-3 text-right font-medium">Vốn đọng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {state.items.map((item) => (
                <tr key={getDeadStockRowKey(item)} className="hover:bg-stone-50">
                  <td className="py-2.5 pr-3 font-mono text-xs text-stone-700">{item.sku}</td>
                  <td className="px-3 py-2.5 text-stone-900">
                    {item.product_name}
                    {(item.size || item.color) ? (
                      <span className="ml-1.5 text-xs text-stone-500">
                        ({[item.color, item.size].filter(Boolean).join(" / ")})
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-stone-700">{item.warehouse_code}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                    {formatInt(item.available_qty)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                    {formatVnd(item.unit_cost_vnd)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono font-medium tabular-nums text-stone-900">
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

        <div className="mt-5 flex items-center justify-center">
          {state.hasMore ? (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={state.status === "loading_more"}
              className="min-h-[44px] rounded-xl bg-stone-900 px-6 text-sm font-medium text-stone-50 transition-colors hover:bg-stone-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              {state.status === "loading_more" ? "Đang tải thêm…" : "Xem thêm hàng tồn chậm"}
            </button>
          ) : (
            <p className="text-xs text-stone-500">Đã hiển thị toàn bộ dữ liệu trong phạm vi lọc hiện tại.</p>
          )}
        </div>
      </section>
    </div>
  );
}
