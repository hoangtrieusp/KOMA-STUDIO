"use client";

import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Download, Filter, Info, X } from "lucide-react";
import type {
  AnalyticsChannel,
  AnalyticsQueryFilters,
  OverviewResponseV2,
  WarehouseCode,
} from "@/lib/analytics/contracts";
import { isAnalyticsChannel } from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd, formatVndCompact } from "@/lib/analytics/format";
import type { ProblemDetails } from "@/lib/analytics/problem";
import { OverviewCharts } from "./OverviewCharts";
import { OverviewDeepCharts } from "./OverviewDeepCharts";
import { ProblemBanner } from "./ProblemBanner";
import { RevenueChart } from "./RevenueChart";

function csvCell(value: string | number): string {
  const text = String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

interface OverviewTabProps {
  data: OverviewResponseV2 | null;
  filters: AnalyticsQueryFilters;
  lockedWarehouseCode?: WarehouseCode;
  isLoading: boolean;
  isColdStart: boolean;
  error: ProblemDetails | null;
  onRetry: () => void;
  onToggleChannel: (channel: AnalyticsChannel) => void;
  onToggleWarehouse: (warehouse: WarehouseCode) => void;
  onClearCrossFilters: () => void;
}

const CHANNEL_NAME_MAP: Record<string, string> = {
  WEB: "Website",
  POS: "Bán tại cửa hàng",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

const CHANNEL_BAR_TONE: Record<string, { bar: string; dot: string }> = {
  POS: { bar: "bg-stone-800", dot: "bg-stone-800" },
  SHOPEE: { bar: "bg-orange-600", dot: "bg-orange-600" },
  TIKTOK: { bar: "bg-teal-600", dot: "bg-teal-600" },
  WEB: { bar: "bg-blue-600", dot: "bg-blue-600" },
};

const WAREHOUSE_NAME_MAP: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Cửa hàng Quận 1",
  "HCM-TD": "Cửa hàng Thủ Đức",
  "HN-CG": "Cửa hàng Cầu Giấy",
};

function DeltaBadge({ val, suffix = "%" }: { val: number | null | undefined; suffix?: string }) {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return <span className="text-stone-400">Chưa có kỳ trước</span>;
  }
  const isPositive = val > 0;
  const isNegative = val < 0;
  const formatted = `${val > 0 ? "+" : ""}${val.toFixed(1).replace(".", ",")}${suffix}`;

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
        isPositive
          ? "bg-emerald-50 text-emerald-700"
          : isNegative
            ? "bg-rose-50 text-rose-700"
            : "bg-stone-100 text-stone-600"
      }`}
    >
      {isPositive ? (
        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
      ) : isNegative ? (
        <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
      ) : null}
      {formatted}
    </span>
  );
}

export function OverviewTab({
  data,
  filters,
  lockedWarehouseCode,
  isLoading,
  isColdStart,
  error,
  onRetry,
  onToggleChannel,
  onToggleWarehouse,
  onClearCrossFilters,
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
  const isRetailOnlineCombo =
    Boolean(filters.warehouse_code && filters.warehouse_code !== "HUB-HCM") &&
    Boolean(filters.channel && filters.channel !== "POS");

  const showCm1Note = kpis.opex_basis === "MISSING" || kpis.reported_cm2_is_cm1;
  const matchingChannelRows = filters.channel
    ? channel_breakdown.filter((row) => row.channel === filters.channel)
    : channel_breakdown;
  const sumChannelCm1 = matchingChannelRows.reduce((acc, row) => acc + Math.trunc(row.cm1_vnd), 0);
  const maxTolerance = rounding_meta?.max_reconciliation_delta_vnd ?? 1;
  const cm1Delta = Math.abs(sumChannelCm1 - Math.trunc(kpis.cm1_vnd));
  const isReconciled =
    isEmptySelection || matchingChannelRows.length === 0 || cm1Delta <= maxTolerance;

  const totalPlatformFees = kpis.marketplace_fee_vnd + kpis.tax_withheld_vnd;
  const grossBeforeDiscount =
    kpis.gross_subtotal_vnd > 0 ? kpis.gross_subtotal_vnd : kpis.gross_revenue_vnd;
  const waterfallBase = Math.max(grossBeforeDiscount, 1);

  const waterfallSteps: Array<{ label: string; value: number; tone: string; isSubtotal?: boolean }> = [
    { label: "Tổng giá trị đơn hàng", value: grossBeforeDiscount, tone: "bg-stone-800", isSubtotal: true },
    { label: "Giảm giá, hoàn tiền", value: -(kpis.discount_total_vnd + kpis.refund_total_vnd), tone: "bg-amber-500" },
    { label: "Doanh thu thuần", value: kpis.net_revenue_vnd, tone: "bg-stone-700", isSubtotal: true },
    ...(kpis.shipping_and_other_delta_vnd !== 0
      ? [{ label: "Phí vận chuyển", value: kpis.shipping_and_other_delta_vnd, tone: "bg-sky-600" }]
      : []),
    ...(totalPlatformFees > 0
      ? [{ label: "Phí sàn, thuế khấu trừ", value: -totalPlatformFees, tone: "bg-rose-600" }]
      : []),
    { label: "Tiền thực nhận về ví", value: kpis.net_payout_vnd, tone: "bg-emerald-600", isSubtotal: true },
    { label: "Giá vốn hàng bán", value: -kpis.cogs_vnd, tone: "bg-orange-500" },
    { label: "Lợi nhuận sau phí", value: kpis.cm1_vnd, tone: "bg-teal-600", isSubtotal: true },
  ];

  const scopeLabel = [
    filters.warehouse_code ? WAREHOUSE_NAME_MAP[filters.warehouse_code] ?? filters.warehouse_code : null,
    filters.channel ? CHANNEL_NAME_MAP[filters.channel] ?? filters.channel : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function handleExportOverviewCsv() {
    if (isEmptySelection) return;
    const rows: Array<Array<string | number>> = [
      ["BÁO CÁO TỔNG QUAN KINH DOANH ĐA KÊNH - KOMA STUDIO"],
      ["Kỳ báo cáo", `${filters.start_date} đến ${filters.end_date}`],
      ["Phạm vi", scopeLabel || "Tất cả chi nhánh · Tất cả kênh"],
      [],
      ["CHỈ TIÊU TỔNG HỢP", "GIÁ TRỊ"],
      ["Số đơn hàng", kpis.order_count],
      ["Giá trị đơn trung bình (VND)", Math.round(kpis.aov_vnd)],
      ["Tổng giá trị đơn hàng (VND)", Math.round(grossBeforeDiscount)],
      ["Giảm giá & hoàn tiền (VND)", -Math.round(kpis.discount_total_vnd + kpis.refund_total_vnd)],
      ["Doanh thu thuần (VND)", Math.round(kpis.net_revenue_vnd)],
      ["Phí sàn & thuế khấu trừ (VND)", -Math.round(totalPlatformFees)],
      ["Tiền thực nhận về ví (VND)", Math.round(kpis.net_payout_vnd)],
      ["Giá vốn hàng bán (VND)", -Math.round(kpis.cogs_vnd)],
      ["Lợi nhuận sau phí (VND)", Math.round(kpis.cm1_vnd)],
      ["Biên lợi nhuận gộp (%)", Number(kpis.gross_margin_pct.toFixed(2))],
      ["Tỷ lệ hủy đơn (%)", Number(kpis.cancel_rate_pct.toFixed(2))],
      ["Tỷ lệ trả hàng (%)", Number(kpis.return_rate_pct.toFixed(2))],
      [],
      [
        "Kênh bán",
        "Số đơn",
        "Doanh thu thuần (VND)",
        "Phí sàn (%)",
        "Lợi nhuận sau phí (VND)",
        "Tỉ suất (%)",
      ],
      ...channel_breakdown.map((row) => {
        const feeRate = row.gross_revenue_vnd > 0 ? (row.fee_vnd / row.gross_revenue_vnd) * 100 : 0;
        return [
          CHANNEL_NAME_MAP[row.channel] ?? row.channel,
          row.order_count,
          Math.round(row.gross_revenue_vnd),
          Number(feeRate.toFixed(2)),
          Math.round(row.cm1_vnd),
          Number(row.cm1_margin_pct.toFixed(2)),
        ];
      }),
    ];
    const csvBody = rows.map((line) => line.map(csvCell).join(",")).join("\n");
    const blob = new Blob(["\ufeff" + csvBody], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `koma-bao-cao-tong-quan-${filters.start_date}-${filters.end_date}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const hasCrossFilter = Boolean(
    filters.channel || (filters.warehouse_code && filters.warehouse_code !== lockedWarehouseCode),
  );

  return (
    <div className={`space-y-6 transition-opacity ${isLoading ? "opacity-60" : "opacity-100"}`}>
      {error ? <ProblemBanner problem={error} onRetry={onRetry} /> : null}

      {hasCrossFilter ? (
        <div
          role="region"
          aria-label="Bộ lọc chéo đang áp dụng"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-300 bg-stone-100/90 px-4 py-2.5 text-xs text-stone-800"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-stone-900">
              <Filter className="h-3.5 w-3.5 text-stone-600" aria-hidden="true" />
              Đang lọc chéo:
            </span>
            {filters.channel ? (
              <button
                type="button"
                onClick={() => onToggleChannel(filters.channel!)}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-stone-900 px-2.5 py-0.5 font-medium text-white transition-colors hover:bg-stone-700"
              >
                <span>Kênh: {CHANNEL_NAME_MAP[filters.channel] ?? filters.channel}</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
            {filters.warehouse_code && filters.warehouse_code !== lockedWarehouseCode ? (
              <button
                type="button"
                onClick={() => onToggleWarehouse(filters.warehouse_code!)}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-stone-900 px-2.5 py-0.5 font-medium text-white transition-colors hover:bg-stone-700"
              >
                <span>
                  Chi nhánh: {WAREHOUSE_NAME_MAP[filters.warehouse_code] ?? filters.warehouse_code}
                </span>
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClearCrossFilters}
            className="inline-flex min-h-[28px] items-center rounded-lg border border-stone-300 bg-white px-2.5 font-medium text-stone-700 transition-colors hover:bg-stone-50 hover:text-stone-900"
          >
            Xóa lọc chéo
          </button>
        </div>
      ) : null}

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
                : isRetailOnlineCombo
                  ? `${WAREHOUSE_NAME_MAP[filters.warehouse_code!] ?? filters.warehouse_code} không xử lý đơn ${CHANNEL_NAME_MAP[filters.channel!] ?? filters.channel}`
                  : "Không có đơn hàng trong bộ lọc hiện tại"}
            </p>
            <p className="mt-0.5 text-sky-800">
              {isHubPosCombo
                ? "Kho Tổng Thủ Đức chỉ xử lý đơn trực tuyến (Website, Shopee, TikTok Shop). Hãy chọn cửa hàng Quận 1, Thủ Đức hoặc Cầu Giấy để xem doanh số bán tại quầy."
                : isRetailOnlineCombo
                  ? "Cửa hàng bán lẻ chỉ ghi nhận đơn mua trực tiếp tại quầy. Các đơn trực tuyến (Website, Shopee, TikTok Shop) được xử lý và giao từ Kho Tổng Thủ Đức."
                  : "Thử nới rộng khoảng thời gian hoặc đặt lại bộ lọc kênh/kho."}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">Doanh thu thuần</p>
            <DeltaBadge val={deltas?.net_revenue_pct} />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums text-stone-900">
            {formatVnd(kpis.net_revenue_vnd)}
          </p>
          <p className="mt-1.5 text-xs text-stone-500">
            {formatInt(kpis.order_count)} đơn · Đơn TB {formatVnd(kpis.aov_vnd)}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">Tiền thực nhận về ví</p>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums text-stone-900">
            {formatVnd(kpis.net_payout_vnd)}
          </p>
          <p className="mt-1.5 text-xs text-stone-500">
            {totalPlatformFees > 0
              ? `Đã trừ phí sàn, thuế: ${formatVndCompact(totalPlatformFees)}`
              : "Không phát sinh phí sàn"}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">Biên lợi nhuận gộp</p>
            <DeltaBadge val={deltas?.gross_margin_pp} suffix=" đ%" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums text-stone-900">
            {formatPct(kpis.gross_margin_pct)}
          </p>
          <p className="mt-1.5 text-xs text-stone-500">
            Lợi nhuận gộp: {formatVndCompact(kpis.gross_margin_vnd)}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">Lợi nhuận sau phí</p>
            <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-stone-700">
              {formatPct(kpis.cm1_margin_pct)}
            </span>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums text-stone-900">
            {formatVnd(kpis.cm1_vnd)}
          </p>
          <p className="mt-1.5 text-xs text-stone-500">
            {showCm1Note ? "Chưa trừ chi phí vận hành cửa hàng" : `Tỉ suất lợi nhuận: ${formatPct(kpis.cm1_margin_pct)}`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-stone-200/80 bg-white px-5 py-3.5 shadow-xs lg:grid-cols-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-stone-500">Tỷ lệ hủy đơn</span>
          <span
            className={`font-mono text-sm font-semibold tabular-nums ${
              kpis.cancel_rate_pct > 5
                ? "text-rose-700"
                : kpis.cancel_rate_pct > 3
                  ? "text-amber-700"
                  : "text-emerald-700"
            }`}
          >
            {formatPct(kpis.cancel_rate_pct, 2)}
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-stone-500">Tỷ lệ trả hàng</span>
          <span
            className={`font-mono text-sm font-semibold tabular-nums ${
              kpis.return_rate_pct > 6
                ? "text-rose-700"
                : kpis.return_rate_pct > 3
                  ? "text-amber-700"
                  : "text-emerald-700"
            }`}
          >
            {formatPct(kpis.return_rate_pct, 2)}
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-stone-500">Tổng tiền giảm giá</span>
          <span className="font-mono text-sm font-semibold tabular-nums text-stone-900">
            {formatVnd(kpis.discount_total_vnd)}
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-stone-500">Tổng hoàn tiền khách</span>
          <span className="font-mono text-sm font-semibold tabular-nums text-stone-900">
            {formatVnd(kpis.refund_total_vnd)}
          </span>
        </div>
      </div>

      <RevenueChart
        dailySeries={data.daily_series}
        previousDailySeries={data.previous_daily_series}
      />

      <OverviewCharts
        channelBreakdown={data.channel_breakdown}
        branchBreakdown={data.branch_breakdown}
        activeChannel={filters.channel}
        activeWarehouse={filters.warehouse_code}
        lockedWarehouseCode={lockedWarehouseCode}
        onToggleChannel={onToggleChannel}
        onToggleWarehouse={onToggleWarehouse}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-stone-900">Chi tiết doanh thu, lợi nhuận</h2>
            {!isEmptySelection ? (
              <span
                title={
                  isReconciled
                    ? "Tổng theo từng kênh khớp hoàn toàn với số tổng toàn kỳ (sai số làm tròn ≤ 1 ₫)."
                    : `Chênh lệch đối soát giữa tổng kỳ và tổng kênh: ${formatVnd(cm1Delta)}`
                }
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  isReconciled ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-800"
                }`}
              >
                {isReconciled ? (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isReconciled ? "Đã đối soát" : `Lệch ${formatVnd(cm1Delta)}`}
              </span>
            ) : null}
          </div>

          {isEmptySelection ? (
            <p className="mt-4 text-sm text-stone-500">
              Chưa có phát sinh doanh thu hay chi phí trong bộ lọc hiện tại.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {waterfallSteps.map((step) => {
                const widthPct = Math.min(100, Math.max(3, Math.round((Math.abs(step.value) / waterfallBase) * 100)));
                return (
                  <li key={step.label} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={step.isSubtotal ? "font-medium text-stone-900" : "text-stone-600"}>
                        {step.label}
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          step.value < 0
                            ? "text-rose-700"
                            : step.isSubtotal
                              ? "font-semibold text-stone-900"
                              : "font-medium text-stone-800"
                        }`}
                      >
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
          )}
        </section>

        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-stone-900">Hiệu quả theo kênh bán</h2>
              {scopeLabel ? (
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                  {scopeLabel}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={handleExportOverviewCsv}
              disabled={isEmptySelection}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Xuất báo cáo tổng quan (.csv)
            </button>
          </div>

          {(() => {
            const totalChannelRev = channel_breakdown.reduce(
              (acc, r) => acc + Math.max(0, r.gross_revenue_vnd),
              0,
            );
            const activeChannels = channel_breakdown.filter((r) => r.gross_revenue_vnd > 0);
            if (totalChannelRev <= 0 || activeChannels.length === 0) return null;
            return (
              <div className="mt-3.5 space-y-2">
                <div
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100"
                  role="img"
                  aria-label="Thanh tỷ trọng doanh thu theo kênh bán"
                >
                  {activeChannels.map((row) => {
                    const sharePct = (row.gross_revenue_vnd / totalChannelRev) * 100;
                    const tone = CHANNEL_BAR_TONE[row.channel]?.bar ?? "bg-stone-500";
                    return (
                      <div
                        key={row.channel}
                        className={tone}
                        style={{ width: `${sharePct}%` }}
                        title={`${CHANNEL_NAME_MAP[row.channel] ?? row.channel}: ${formatPct(sharePct)}`}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
                  {activeChannels.map((row) => {
                    const sharePct = (row.gross_revenue_vnd / totalChannelRev) * 100;
                    const dot = CHANNEL_BAR_TONE[row.channel]?.dot ?? "bg-stone-500";
                    return (
                      <span key={row.channel} className="inline-flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
                        <span>{CHANNEL_NAME_MAP[row.channel] ?? row.channel}</span>
                        <span className="font-mono font-semibold tabular-nums text-stone-900">
                          {formatPct(sharePct)}
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs text-stone-500">
                  <th className="py-2.5 pr-3 font-medium">Kênh bán</th>
                  <th className="px-3 py-2.5 text-right font-medium">Số đơn</th>
                  <th className="px-3 py-2.5 text-right font-medium">Doanh thu thuần</th>
                  <th className="px-3 py-2.5 text-right font-medium">Phí sàn</th>
                  <th className="px-3 py-2.5 text-right font-medium">Lợi nhuận sau phí</th>
                  <th className="py-2.5 pl-3 text-right font-medium">Tỉ suất</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {channel_breakdown.map((row) => {
                  const feeRate = row.gross_revenue_vnd > 0 ? (row.fee_vnd / row.gross_revenue_vnd) * 100 : 0;
                  const isEmptyRow = row.order_count === 0;
                  const isSelectedRow = filters.channel === row.channel;
                  const clickable = !isEmptyRow && isAnalyticsChannel(row.channel);
                  return (
                    <tr
                      key={row.channel}
                      onClick={() => {
                        if (clickable && isAnalyticsChannel(row.channel)) {
                          onToggleChannel(row.channel);
                        }
                      }}
                      className={`transition-colors ${
                        isSelectedRow
                          ? "bg-stone-100/90"
                          : clickable
                            ? "cursor-pointer hover:bg-stone-50/80"
                            : ""
                      } ${isEmptyRow ? "text-stone-400" : ""}`}
                    >
                      <td className={`py-3 pr-3 font-medium ${isEmptyRow ? "text-stone-400" : "text-stone-900"}`}>
                        {CHANNEL_NAME_MAP[row.channel] ?? row.channel}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {isEmptyRow ? "—" : formatInt(row.order_count)}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums ${isEmptyRow ? "" : "text-stone-900"}`}>
                        {isEmptyRow ? "—" : formatVnd(row.gross_revenue_vnd)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {!isEmptyRow && feeRate > 0 ? formatPct(feeRate, 1) : "—"}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums ${isEmptyRow ? "" : "font-medium text-stone-900"}`}>
                        {isEmptyRow ? "—" : formatVnd(row.cm1_vnd)}
                      </td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums">
                        {isEmptyRow ? "—" : formatPct(row.cm1_margin_pct)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-[11px] text-stone-500">
            Thuế sàn khấu trừ tại nguồn áp dụng theo Nghị định 117/2025/NĐ-CP (1% GTGT + 0,5% TNCN =
            1,5% trên doanh thu bán hàng hóa từ 01/07/2025). Toàn bộ số tiền hiển thị theo đơn vị VND.
          </p>
        </section>
      </div>

      <OverviewDeepCharts
        customerMix={data.customer_mix}
        returnByChannel={data.return_reasons_by_channel}
        cohortSeries={data.cohort_series}
        topProducts={data.top_products}
        activeChannel={filters.channel}
        startDate={filters.start_date}
        endDate={filters.end_date}
        onToggleChannel={onToggleChannel}
      />
    </div>
  );
}
