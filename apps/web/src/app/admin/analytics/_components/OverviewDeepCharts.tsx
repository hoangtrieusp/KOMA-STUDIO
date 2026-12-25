"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowUpRight, ExternalLink, Package } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  Rectangle,
  ReferenceLine,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type PieSectorShapeProps,
  type TooltipContentProps,
} from "recharts";
import type {
  AnalyticsChannel,
  OverviewResponseV2,
} from "@/lib/analytics/contracts";
import { isAnalyticsChannel } from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd, formatVndCompact } from "@/lib/analytics/format";

type CustomerMixV2 = NonNullable<OverviewResponseV2["customer_mix"]>;
type ChannelReturnItemV2 = NonNullable<OverviewResponseV2["return_reasons_by_channel"]>[number];
type CohortPointV2 = OverviewResponseV2["cohort_series"][number];
type TopProductV2 = NonNullable<OverviewResponseV2["top_products"]>[number];

interface OverviewDeepChartsProps {
  customerMix?: CustomerMixV2 | null;
  returnByChannel?: ChannelReturnItemV2[];
  cohortSeries: CohortPointV2[];
  topProducts?: TopProductV2[];
  activeChannel?: AnalyticsChannel;
  startDate: string;
  endDate: string;
  onToggleChannel: (channel: AnalyticsChannel) => void;
}

const CHANNEL_LABELS: Record<string, string> = {
  WEB: "Website",
  POS: "Tại cửa hàng",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

interface MixSlice {
  key: string;
  label: string;
  color: string;
  revenue_vnd: number;
  orders: number;
  customers: number | null;
  share_pct: number;
}

interface ReturnBarDatum {
  channel: string;
  label: string;
  cancel_rate_pct: number;
  return_rate_pct: number;
  total_orders: number;
  cancelled_orders: number;
  returned_orders: number;
  defective_returns: number;
  non_defective_returns: number;
  refund_vnd: number;
}

interface CohortChartDatum {
  cohort_month: string;
  monthLabel: string;
  customer_count: number;
  cohort_ltv_vnd: number;
  total_value_vnd: number;
}

interface TopProductBarDatum extends TopProductV2 {
  shortName: string;
}

function formatMonthVi(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length < 2) return isoDate;
  return `T${parts[1]}/${parts[0].slice(-2)}`;
}

function truncateLabel(text: string, maxLen = 22): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function CustomerMixTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as MixSlice | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[205px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: row.color }} />
        <p className="font-semibold text-stone-900">{row.label}</p>
      </div>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Doanh thu</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatVnd(row.revenue_vnd)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Tỷ trọng DT</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatPct(row.share_pct, 1)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Số đơn hàng</dt>
          <dd className="font-mono tabular-nums text-stone-800">{formatInt(row.orders)} đơn</dd>
        </div>
        {row.customers !== null ? (
          <div className="flex items-center justify-between gap-4">
            <dt>Số khách hàng</dt>
            <dd className="font-mono tabular-nums text-stone-800">{formatInt(row.customers)} khách</dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

function ReturnChannelTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as ReturnBarDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[225px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <p className="font-semibold text-stone-900">{row.label}</p>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Tổng đơn phát sinh</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatInt(row.total_orders)} đơn
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Đơn hủy</dt>
          <dd className="font-mono font-semibold tabular-nums text-rose-700">
            {formatInt(row.cancelled_orders)} ({formatPct(row.cancel_rate_pct, 2)})
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Đơn trả hàng</dt>
          <dd className="font-mono font-semibold tabular-nums text-amber-700">
            {formatInt(row.returned_orders)} ({formatPct(row.return_rate_pct, 2)})
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-stone-500">
          <dt>Lỗi sản phẩm / Khác</dt>
          <dd className="font-mono tabular-nums">
            {formatInt(row.defective_returns)} / {formatInt(row.non_defective_returns)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-stone-100 pt-1">
          <dt>Tổng hoàn tiền</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatVnd(row.refund_vnd)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 border-t border-stone-100 pt-1.5 text-[11px] text-stone-500">
        Bấm vào cột để lọc chéo theo kênh này
      </p>
    </div>
  );
}

function CohortTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as CohortChartDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[215px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <p className="font-semibold text-stone-900">Nhóm khách tháng {row.monthLabel}</p>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Số khách gia nhập</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatInt(row.customer_count)} khách
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>LTV trung bình</dt>
          <dd className="font-mono font-semibold tabular-nums text-teal-700">
            {formatVnd(row.cohort_ltv_vnd)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-stone-100 pt-1">
          <dt>Tổng đóng góp ước tính</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatVndCompact(row.total_value_vnd)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function TopProductTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as TopProductBarDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[235px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <p className="font-semibold text-stone-900">{row.product_name}</p>
      <p className="mt-0.5 text-[11px] text-stone-500">
        {[row.spu_code, row.category_name].filter(Boolean).join(" · ") || "Sản phẩm KOMA"}
      </p>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Doanh thu thuần</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatVnd(row.net_revenue_vnd)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Lợi nhuận gộp</dt>
          <dd className="font-mono font-semibold tabular-nums text-teal-700">
            {formatVnd(row.gross_margin_vnd)} ({formatPct(row.gross_margin_pct, 1)})
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Số lượng bán</dt>
          <dd className="font-mono tabular-nums text-stone-800">{formatInt(row.units_sold)} sp</dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-stone-100 pt-1">
          <dt>Tồn khả dụng</dt>
          <dd className="font-mono tabular-nums text-stone-800">
            {formatInt(row.available_total)} sp
            {row.low_or_oos_sizes > 0 ? (
              <span className="ml-1 text-amber-700">
                (thiếu {row.low_or_oos_sizes}/{row.total_sizes} size)
              </span>
            ) : null}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function OverviewDeepCharts({
  customerMix,
  returnByChannel = [],
  cohortSeries,
  topProducts = [],
  activeChannel,
  startDate,
  endDate,
  onToggleChannel,
}: OverviewDeepChartsProps) {
  const mixSlices = useMemo<MixSlice[]>(() => {
    if (!customerMix) return [];
    const totalRev =
      Math.max(0, customerMix.returning_revenue_vnd) +
      Math.max(0, customerMix.new_revenue_vnd) +
      Math.max(0, customerMix.guest_revenue_vnd);
    const items: MixSlice[] = [
      {
        key: "returning",
        label: "Khách quay lại",
        color: "#0d9488",
        revenue_vnd: Math.max(0, customerMix.returning_revenue_vnd),
        orders: customerMix.returning_orders,
        customers: customerMix.returning_customers,
        share_pct: totalRev > 0 ? (Math.max(0, customerMix.returning_revenue_vnd) / totalRev) * 100 : 0,
      },
      {
        key: "new",
        label: "Khách mới",
        color: "#1c1917",
        revenue_vnd: Math.max(0, customerMix.new_revenue_vnd),
        orders: customerMix.new_orders,
        customers: customerMix.new_customers,
        share_pct: totalRev > 0 ? (Math.max(0, customerMix.new_revenue_vnd) / totalRev) * 100 : 0,
      },
      {
        key: "guest",
        label: "Khách lẻ (Guest)",
        color: "#2563eb",
        revenue_vnd: Math.max(0, customerMix.guest_revenue_vnd),
        orders: customerMix.guest_orders,
        customers: null,
        share_pct: totalRev > 0 ? (Math.max(0, customerMix.guest_revenue_vnd) / totalRev) * 100 : 0,
      },
    ];
    return items.filter((item) => item.revenue_vnd > 0 || item.orders > 0);
  }, [customerMix]);

  const returnData = useMemo<ReturnBarDatum[]>(() => {
    return returnByChannel
      .filter((r) => r.total_orders > 0)
      .map((r) => ({
        channel: r.channel,
        label: CHANNEL_LABELS[r.channel] ?? r.channel,
        cancel_rate_pct: Number(r.cancel_rate_pct.toFixed(2)),
        return_rate_pct: Number(r.return_rate_pct.toFixed(2)),
        total_orders: r.total_orders,
        cancelled_orders: r.cancelled_orders,
        returned_orders: r.returned_orders,
        defective_returns: r.defective_returns,
        non_defective_returns: r.non_defective_returns,
        refund_vnd: r.refund_vnd,
      }));
  }, [returnByChannel]);

  const cohortData = useMemo<CohortChartDatum[]>(() => {
    return cohortSeries.map((c) => ({
      cohort_month: c.cohort_month,
      monthLabel: formatMonthVi(c.cohort_month),
      customer_count: c.customer_count,
      cohort_ltv_vnd: c.cohort_ltv_vnd,
      total_value_vnd: Math.round(c.customer_count * c.cohort_ltv_vnd),
    }));
  }, [cohortSeries]);

  const topProductData = useMemo<TopProductBarDatum[]>(() => {
    return [...topProducts]
      .sort((a, b) => b.net_revenue_vnd - a.net_revenue_vnd)
      .slice(0, 8)
      .map((p) => ({
        ...p,
        shortName: truncateLabel(p.product_name, 22),
      }));
  }, [topProducts]);

  const renderMixSector = (props: PieSectorShapeProps) => {
    const slice = mixSlices[props.index];
    return (
      <Sector
        {...props}
        fill={slice?.color ?? "#57534e"}
        stroke="#ffffff"
        strokeWidth={2}
      />
    );
  };

  const renderCancelBar = (props: BarShapeProps) => {
    const datum = returnData[props.index];
    const isDimmed = Boolean(activeChannel && datum && datum.channel !== activeChannel);
    return (
      <Rectangle
        {...props}
        radius={[5, 5, 0, 0]}
        fill="#e11d48"
        fillOpacity={isDimmed ? 0.28 : 1}
        className="cursor-pointer transition-opacity"
        onClick={() => {
          if (datum && isAnalyticsChannel(datum.channel)) {
            onToggleChannel(datum.channel);
          }
        }}
      />
    );
  };

  const renderReturnBar = (props: BarShapeProps) => {
    const datum = returnData[props.index];
    const isDimmed = Boolean(activeChannel && datum && datum.channel !== activeChannel);
    return (
      <Rectangle
        {...props}
        radius={[5, 5, 0, 0]}
        fill="#d97706"
        fillOpacity={isDimmed ? 0.28 : 1}
        className="cursor-pointer transition-opacity"
        onClick={() => {
          if (datum && isAnalyticsChannel(datum.channel)) {
            onToggleChannel(datum.channel);
          }
        }}
      />
    );
  };

  const buildOrdersHref = (extra: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    if (startDate) qs.set("from", startDate);
    if (endDate) qs.set("to", endDate);
    if (activeChannel) qs.set("channel", activeChannel);
    for (const [k, v] of Object.entries(extra)) {
      if (v) qs.set(k, v);
    }
    const str = qs.toString();
    return str ? `/admin/orders?${str}` : "/admin/orders";
  };

  const ordersDrillBase = buildOrdersHref();
  const returnsDrillHref = buildOrdersHref({ tab: "returns" });
  const cancelledDrillHref = buildOrdersHref({ status: "CANCELLED" });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Cơ cấu khách hàng mới &amp; quay lại
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Tỷ trọng doanh thu 3 nhóm (tỷ lệ quay lại tính trên khách có tài khoản, không gồm khách lẻ POS)
            </p>
          </div>

          {mixSlices.length === 0 || !customerMix ? (
            <p className="mt-6 text-sm text-stone-500">
              Chưa có dữ liệu phân loại khách hàng cho bộ lọc hiện tại.
            </p>
          ) : (
            <>
              <div className="relative mt-2 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
                <PieChart responsive style={{ width: "100%", height: 220 }}>
                  <Pie
                    data={mixSlices}
                    dataKey="revenue_vnd"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius="58%"
                    outerRadius="84%"
                    paddingAngle={2}
                    shape={renderMixSector}
                    isAnimationActive={false}
                  />
                  <Tooltip content={CustomerMixTooltip} />
                </PieChart>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[11px] font-medium text-stone-500">Tỷ lệ quay lại</span>
                  <span className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-stone-900">
                    {formatPct(customerMix.repeat_customer_rate_pct, 1)}
                  </span>
                  <span className="text-[11px] text-stone-500">
                    {formatPct(customerMix.returning_revenue_share_pct, 1)} DT
                  </span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                {mixSlices.map((slice) => (
                  <div
                    key={slice.key}
                    className="rounded-xl border border-stone-200/80 bg-stone-50/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-1.5 text-stone-600">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium">{slice.label}</span>
                    </div>
                    <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-stone-900">
                      {formatPct(slice.share_pct, 1)}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      {formatInt(slice.orders)} đơn
                      {slice.customers !== null ? ` · ${formatInt(slice.customers)} KH` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Tỷ lệ hủy đơn &amp; trả hàng theo kênh
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Đường đứt nét: mục tiêu nội bộ 5% (tham chiếu sàn VN: Shopee NFR ≥10% phạt điểm · TikTok Shop mục tiêu &lt;2,5%) · Bấm cột để lọc chéo
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={returnsDrillHref}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-100"
              >
                <span>Khoan sâu đổi trả</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href={cancelledDrillHref}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100"
              >
                <span>Đơn đã hủy</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-rose-600" aria-hidden="true" />
              Tỷ lệ hủy (%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-amber-600" aria-hidden="true" />
              Tỷ lệ trả hàng (%)
            </span>
          </div>

          {returnData.length === 0 ? (
            <p className="mt-6 text-sm text-stone-500">
              Chưa có dữ liệu hủy/trả hàng theo kênh trong bộ lọc hiện tại.
            </p>
          ) : (
            <div className="mt-3 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
              <BarChart
                responsive
                data={returnData}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                barGap={6}
                style={{ width: "100%", height: 224 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: "#57534e" }}
                  tickLine={false}
                  axisLine={{ stroke: "#e7e5e4" }}
                />
                <YAxis
                  width="auto"
                  domain={[0, "auto"]}
                  tick={{ fontSize: 11, fill: "#78716c" }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <Tooltip content={ReturnChannelTooltip} cursor={{ fill: "#f5f5f4" }} />
                <ReferenceLine y={5} stroke="#78716c" strokeDasharray="4 4" />
                <Bar
                  dataKey="cancel_rate_pct"
                  name="Tỷ lệ hủy (%)"
                  shape={renderCancelBar}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="return_rate_pct"
                  name="Tỷ lệ trả hàng (%)"
                  shape={renderReturnBar}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
              </BarChart>
            </div>
          )}
        </section>
      </div>

      <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Giá trị vòng đời khách hàng theo tháng (Cohort LTV)
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Số khách gia nhập theo tháng (cột) và LTV trung bình tích lũy đến hiện tại (đường · lưu ý nhóm tháng mới nhất chưa đủ thời gian tích lũy mua lại)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-stone-500" aria-hidden="true" />
              Khách mới (trục trái)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full bg-teal-600" aria-hidden="true" />
              LTV trung bình (trục phải)
            </span>
          </div>
        </div>

        {cohortData.length === 0 ? (
          <p className="mt-5 text-sm text-stone-500">
            Chưa có dữ liệu phân tích nhóm khách hàng (Cohort) cho bộ lọc hiện tại.
          </p>
        ) : (
          <div className="mt-3 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
            <ComposedChart
              responsive
              data={cohortData}
              margin={{ top: 12, right: 12, left: 0, bottom: 4 }}
              style={{ width: "100%", height: 248 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
              <XAxis
                dataKey="monthLabel"
                tick={{ fontSize: 11, fill: "#57534e" }}
                tickLine={false}
                axisLine={{ stroke: "#e7e5e4" }}
              />
              <YAxis
                yAxisId="left"
                width="auto"
                domain={[0, "auto"]}
                tick={{ fontSize: 11, fill: "#78716c" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `${formatInt(v)} KH`}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                width="auto"
                domain={[0, "auto"]}
                tick={{ fontSize: 11, fill: "#0f766e" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => formatVndCompact(v)}
              />
              <Tooltip content={CohortTooltip} cursor={{ fill: "#f5f5f4" }} />
              <Bar
                yAxisId="left"
                dataKey="customer_count"
                name="Số khách gia nhập"
                fill="#78716c"
                radius={[5, 5, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="cohort_ltv_vnd"
                name="LTV trung bình"
                stroke="#0d9488"
                strokeWidth={2.25}
                dot={{ r: 3.5, fill: "#0d9488", stroke: "#ffffff", strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: "#0d9488", stroke: "#ffffff", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </div>
        )}
      </section>

      <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Top sản phẩm bán chạy &amp; Khoan sâu chi tiết (Drill-down)
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Xếp hạng theo doanh thu thuần và lợi nhuận gộp · Bấm trực tiếp vào sản phẩm để mở danh mục hoặc đơn hàng liên quan
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/products"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-100"
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mở danh mục sản phẩm</span>
            </Link>
            <Link
              href={ordersDrillBase}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100"
            >
              <span>Xem danh sách đơn hàng</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {topProductData.length === 0 ? (
          <p className="mt-5 text-sm text-stone-500">
            Chưa có dữ liệu sản phẩm bán chạy cho bộ lọc hiện tại.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="min-w-0 xl:col-span-5" style={{ touchAction: "pan-y" }}>
              <div className="mb-2 flex items-center gap-4 text-xs text-stone-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-stone-900" aria-hidden="true" />
                  Doanh thu thuần
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" aria-hidden="true" />
                  Lợi nhuận gộp
                </span>
              </div>
              <BarChart
                responsive
                layout="vertical"
                data={topProductData}
                margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                barGap={3}
                style={{ width: "100%", height: Math.max(220, topProductData.length * 42) }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, "auto"]}
                  tick={{ fontSize: 11, fill: "#78716c" }}
                  tickLine={false}
                  axisLine={{ stroke: "#e7e5e4" }}
                  tickFormatter={(v: number) => formatVndCompact(v)}
                />
                <YAxis
                  type="category"
                  dataKey="shortName"
                  width={132}
                  tick={{ fontSize: 11, fill: "#44403c" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={TopProductTooltip} cursor={{ fill: "#f5f5f4" }} />
                <Bar
                  dataKey="net_revenue_vnd"
                  name="Doanh thu thuần"
                  fill="#1c1917"
                  radius={[0, 4, 4, 0]}
                  barSize={12}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="gross_margin_vnd"
                  name="Lợi nhuận gộp"
                  fill="#0d9488"
                  radius={[0, 4, 4, 0]}
                  barSize={12}
                  isAnimationActive={false}
                />
              </BarChart>
            </div>

            <div className="min-w-0 overflow-x-auto xl:col-span-7">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500">
                    <th className="py-2 pr-3 font-medium">Sản phẩm / SPU</th>
                    <th className="px-2.5 py-2 text-right font-medium">SL bán</th>
                    <th className="px-2.5 py-2 text-right font-medium">Doanh thu thuần</th>
                    <th className="px-2.5 py-2 text-right font-medium">Biên LN</th>
                    <th className="px-2.5 py-2 text-right font-medium">Tồn kho</th>
                    <th className="py-2 pl-2.5 text-right font-medium">Khoan sâu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {topProductData.map((p) => {
                    const searchToken = p.spu_code || p.product_name;
                    const productHref = `/admin/products?q=${encodeURIComponent(searchToken)}`;
                    const orderHref = buildOrdersHref({ q: searchToken });
                    const hasLowSizes = p.low_or_oos_sizes > 0;
                    return (
                      <tr key={p.product_id} className="transition-colors hover:bg-stone-50/80">
                        <td className="py-2.5 pr-3">
                          <Link
                            href={productHref}
                            className="font-medium text-stone-900 underline-offset-2 hover:underline"
                          >
                            {p.product_name}
                          </Link>
                          <p className="mt-0.5 text-[11px] text-stone-500">
                            {[p.spu_code, p.category_name].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-stone-800">
                          {formatInt(p.units_sold)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono font-medium tabular-nums text-stone-900">
                          {formatVnd(p.net_revenue_vnd)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-teal-700">
                          {formatPct(p.gross_margin_pct, 1)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                          <span className={hasLowSizes ? "font-medium text-amber-700" : "text-stone-700"}>
                            {formatInt(p.available_total)}
                          </span>
                          {hasLowSizes ? (
                            <span className="block text-[10px] text-amber-600">
                              thiếu {p.low_or_oos_sizes}/{p.total_sizes} size
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2.5 pl-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Link
                              href={productHref}
                              className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-[11px] font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                              title={`Xem sản phẩm ${p.product_name}`}
                            >
                              <span>SP</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </Link>
                            <Link
                              href={orderHref}
                              className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-stone-200 bg-stone-50 px-2 text-[11px] font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                              title={`Xem đơn hàng liên quan ${p.product_name}`}
                            >
                              <span>Đơn</span>
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
