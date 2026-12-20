"use client";

import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { AnalyticsQueryFilters, OverviewResponseV2 } from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd, formatVndCompact } from "@/lib/analytics/format";
import type { ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";
import { RevenueChart } from "./RevenueChart";

interface OverviewTabProps {
  data: OverviewResponseV2 | null;
  filters: AnalyticsQueryFilters;
  isLoading: boolean;
  isColdStart: boolean;
  error: ProblemDetails | null;
  onRetry: () => void;
}

const CHANNEL_NAME_MAP: Record<string, string> = {
  WEB: "Website",
  POS: "POS tại quầy",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

export function OverviewTab({
  data,
  filters,
  isLoading,
  isColdStart,
  error,
  onRetry,
}: OverviewTabProps) {
  if (error && !data) {
    return <ProblemBanner problem={error} onRetry={onRetry} />;
  }

  if (!data && isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        {isColdStart ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            Đang kết nối máy chủ dữ liệu… vui lòng chờ vài giây.
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-stone-200" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-stone-200" />
      </div>
    );
  }

  if (!data) return null;

  const { kpis, channel_breakdown, rounding_meta, deltas } = data;
  const isEmptySelection = kpis.order_count === 0;
  const isHubPosCombo = filters.warehouse_code === "HUB-HCM" && filters.channel === "POS";

  const showCm1Badge = kpis.opex_basis === "MISSING" || kpis.reported_cm2_is_cm1;
  const sumChannelCm1 = channel_breakdown.reduce((acc, row) => acc + Math.trunc(row.cm1_vnd), 0);
  const maxTolerance = rounding_meta?.max_reconciliation_delta_vnd ?? 1;
  const cm1Delta = Math.abs(sumChannelCm1 - Math.trunc(kpis.cm1_vnd));
  const isReconciled = channel_breakdown.length === 0 || cm1Delta <= maxTolerance;

  const waterfallBase = Math.max(kpis.gross_revenue_vnd, 1);
  const waterfallSteps: Array<{ label: string; value: number; tone: string }> = [
    { label: "Doanh thu gộp", value: kpis.gross_revenue_vnd, tone: "bg-stone-800" },
    { label: "Giảm giá & Hoàn tiền", value: -(kpis.discount_total_vnd + kpis.refund_total_vnd), tone: "bg-amber-600" },
    { label: "Doanh thu thuần", value: kpis.net_revenue_vnd, tone: "bg-stone-700" },
    { label: "Vận chuyển & điều chỉnh", value: kpis.shipping_and_other_delta_vnd, tone: "bg-sky-700" },
    { label: "Phí sàn & thuế khấu trừ", value: -(kpis.marketplace_fee_vnd + kpis.tax_withheld_vnd), tone: "bg-rose-700" },
    { label: "Tiền thực nhận về ví", value: kpis.net_payout_vnd, tone: "bg-emerald-700" },
    { label: "Giá vốn hàng bán", value: -kpis.cogs_vnd, tone: "bg-orange-700" },
    { label: "Lợi nhuận sau phí (chưa trừ chi phí vận hành)", value: kpis.cm1_vnd, tone: "bg-teal-700" },
  ];

  const popText = (val: number | null | undefined, suffix = "%") =>
    val === null || val === undefined ? "—" : `${val > 0 ? "+" : ""}${val.toFixed(1)}${suffix}`;

  return (
    <div className={`space-y-6 transition-opacity ${isLoading ? "opacity-60" : "opacity-100"}`}>
      {error ? <ProblemBanner problem={error} onRetry={onRetry} /> : null}

      {isEmptySelection ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900"
        >
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-sky-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {isHubPosCombo
                ? "Kho Tổng Thủ Đức không bán trực tiếp tại cửa hàng"
                : "Không có đơn hàng trong bộ lọc hiện tại"}
            </p>
            <p className="mt-0.5 text-sky-800">
              {isHubPosCombo
                ? "Kho Tổng Thủ Đức chỉ xử lý đơn trực tuyến (Website, Shopee, TikTok Shop). Hãy chọn cửa hàng Quận 1, Thủ Đức hoặc Cầu Giấy để xem doanh số bán tại quầy."
                : "Thử nới rộng khoảng thời gian hoặc đặt lại bộ lọc kênh/kho."}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Doanh thu thuần</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatVnd(kpis.net_revenue_vnd)}
          </p>
          <p className="mt-1 text-xs text-stone-600">
            {formatInt(kpis.order_count)} đơn · So kỳ trước: {popText(deltas?.net_revenue_pct)}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Tiền thực nhận về ví</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatVnd(kpis.net_payout_vnd)}
          </p>
          <p className="mt-1 text-xs text-stone-600">
            Phí &amp; thuế sàn: {formatVndCompact(kpis.marketplace_fee_vnd + kpis.tax_withheld_vnd)}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Biên lợi nhuận gộp</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatPct(kpis.gross_margin_pct)}
          </p>
          <p className="mt-1 text-xs text-stone-600">
            {formatVndCompact(kpis.gross_margin_vnd)} · So kỳ trước: {popText(deltas?.gross_margin_pp, " điểm %")}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-600">Lợi nhuận sau phí</p>
            {showCm1Badge ? (
              <span
                title="Tính theo lợi nhuận đóng góp CM1, chưa khấu trừ chi phí vận hành cửa hàng (OPEX)."
                className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
              >
                Chưa trừ chi phí vận hành
              </span>
            ) : null}
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatVnd(kpis.cm1_vnd)}
          </p>
          <p className="mt-1 text-xs text-stone-600">
            Tỉ suất: {formatPct(kpis.cm1_margin_pct)} · Đơn trung bình: {formatVndCompact(kpis.aov_vnd)}
          </p>
        </div>
      </div>

      {!deltas ? (
        <p className="text-xs text-stone-500">Kỳ trước chưa có dữ liệu để so sánh tăng trưởng.</p>
      ) : null}

      <RevenueChart
        dailySeries={data.daily_series}
        previousDailySeries={data.previous_daily_series}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-stone-900">Cơ cấu doanh thu &amp; lợi nhuận</h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                isReconciled ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
              }`}
            >
              {isReconciled ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isReconciled ? "Khớp ≤ 1 ₫" : `Lệch ${formatVnd(cm1Delta)}`}
            </span>
          </div>

          <ul className="mt-4 space-y-2.5">
            {waterfallSteps.map((step) => {
              const widthPct = Math.min(100, Math.max(4, Math.round((Math.abs(step.value) / waterfallBase) * 100)));
              return (
                <li key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-stone-700">{step.label}</span>
                    <span className="font-mono font-medium tabular-nums text-stone-900">
                      {step.value < 0 ? "-" : ""}
                      {formatVnd(Math.abs(step.value))}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                    <div className={`h-full rounded-full ${step.tone}`} style={{ width: `${widthPct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm xl:col-span-7">
          <h2 className="text-base font-semibold text-stone-900">So sánh hiệu quả 4 kênh bán</h2>
          <p className="mt-1 text-xs text-stone-500">
            Thuế sàn khấu trừ theo Nghị định 252/2026/NĐ-CP. Số liệu tiền tệ làm tròn số nguyên VND.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                  <th className="py-2.5 pr-3 font-medium">Kênh</th>
                  <th className="px-3 py-2.5 text-right font-medium">Đơn</th>
                  <th className="px-3 py-2.5 text-right font-medium">Doanh thu gộp</th>
                  <th className="px-3 py-2.5 text-right font-medium">Phí sàn (%)</th>
                  <th className="px-3 py-2.5 text-right font-medium">Lợi nhuận sau phí</th>
                  <th className="py-2.5 pl-3 text-right font-medium">Tỉ suất LN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {channel_breakdown.map((row) => {
                  const feeRate = row.gross_revenue_vnd > 0 ? (row.fee_vnd / row.gross_revenue_vnd) * 100 : 0;
                  return (
                    <tr key={row.channel} className="hover:bg-stone-50">
                      <td className="py-3 pr-3 font-medium text-stone-900">
                        {CHANNEL_NAME_MAP[row.channel] ?? row.channel}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">
                        {formatInt(row.order_count)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-900">
                        {formatVnd(row.gross_revenue_vnd)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">
                        {formatPct(feeRate, 2)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-stone-900">
                        {formatVnd(row.cm1_vnd)}
                      </td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums text-stone-700">
                        {formatPct(row.cm1_margin_pct)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
