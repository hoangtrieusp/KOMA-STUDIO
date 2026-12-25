"use client";

import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import type { DailyRevenuePointV2 } from "@/lib/analytics/contracts";
import { formatDateVi, formatInt, formatPct, formatVnd, formatVndCompact } from "@/lib/analytics/format";

interface RevenueChartProps {
  dailySeries: DailyRevenuePointV2[];
  previousDailySeries?: DailyRevenuePointV2[];
}

interface ChartRow {
  revenue_date: string;
  shortDate: string;
  currentVal: number;
  prevVal: number | null;
  gross_revenue_vnd: number;
  order_count: number;
  discount_total_vnd: number;
  aov_vnd: number;
  prev_date: string | null;
  prev_revenue_vnd: number | null;
  prev_orders: number | null;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function RevenueTooltip(
  props: TooltipContentProps & { isOrders: boolean; showPrevious: boolean },
) {
  const { active, payload, isOrders, showPrevious } = props;
  if (!active || !payload || payload.length === 0) return null;

  const row = payload[0]?.payload as ChartRow | undefined;
  if (!row) return null;

  const prevVal = row.prevVal;
  const deltaPct =
    prevVal !== null && prevVal > 0 ? ((row.currentVal - prevVal) / prevVal) * 100 : null;

  return (
    <div className="min-w-[220px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <p className="font-semibold text-stone-900">Ngày {formatDateVi(row.revenue_date)}</p>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Doanh thu gộp</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatVnd(row.gross_revenue_vnd)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Số đơn hàng</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatInt(row.order_count)} đơn
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Giá trị đơn TB</dt>
          <dd className="font-mono tabular-nums text-stone-800">{formatVnd(row.aov_vnd)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Giảm giá</dt>
          <dd className="font-mono tabular-nums text-amber-700">
            {row.discount_total_vnd > 0 ? `-${formatVnd(row.discount_total_vnd)}` : "0 ₫"}
          </dd>
        </div>
        {showPrevious && prevVal !== null ? (
          <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5">
            <dt className="text-stone-500">
              Kỳ trước{row.prev_date ? ` (${formatShortDate(row.prev_date)})` : ""}
            </dt>
            <dd className="font-mono tabular-nums text-stone-700">
              {isOrders ? `${formatInt(prevVal)} đơn` : formatVndCompact(prevVal)}
              {deltaPct !== null ? (
                <span
                  className={`ml-1.5 font-semibold ${
                    deltaPct > 0
                      ? "text-emerald-700"
                      : deltaPct < 0
                        ? "text-rose-700"
                        : "text-stone-500"
                  }`}
                >
                  ({deltaPct > 0 ? "+" : ""}
                  {formatPct(deltaPct, 1)})
                </span>
              ) : null}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export function RevenueChart({ dailySeries, previousDailySeries = [] }: RevenueChartProps) {
  const [metric, setMetric] = useState<"revenue" | "orders">("revenue");
  const [showPrevious, setShowPrevious] = useState(
    previousDailySeries.length > 0 && dailySeries.length <= 31,
  );

  const isOrders = metric === "orders";
  const hasPrevious = previousDailySeries.length > 0;

  const chartData = useMemo<ChartRow[]>(() => {
    return dailySeries.map((d, i) => {
      const prev = previousDailySeries[i] ?? null;
      const currentVal = isOrders ? d.order_count : d.gross_revenue_vnd;
      const prevVal = prev ? (isOrders ? prev.order_count : prev.gross_revenue_vnd) : null;
      return {
        revenue_date: d.revenue_date,
        shortDate: formatShortDate(d.revenue_date),
        currentVal,
        prevVal,
        gross_revenue_vnd: d.gross_revenue_vnd,
        order_count: d.order_count,
        discount_total_vnd: d.discount_total_vnd,
        aov_vnd: d.order_count > 0 ? Math.round(d.gross_revenue_vnd / d.order_count) : 0,
        prev_date: prev?.revenue_date ?? null,
        prev_revenue_vnd: prev?.gross_revenue_vnd ?? null,
        prev_orders: prev?.order_count ?? null,
      };
    });
  }, [dailySeries, previousDailySeries, isOrders]);

  if (dailySeries.length === 0) {
    return (
      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-stone-900">Biểu đồ doanh thu theo ngày</h2>
        <p className="mt-3 text-sm text-stone-500">
          Chưa có chuỗi dữ liệu doanh thu theo ngày cho bộ lọc hiện tại.
        </p>
      </section>
    );
  }

  const totalValue = chartData.reduce((acc, d) => acc + d.currentVal, 0);
  const avgDaily = Math.round(totalValue / chartData.length);
  let peakPoint = chartData[0];
  for (const d of chartData) {
    if (d.currentVal > peakPoint.currentVal) peakPoint = d;
  }

  const renderTooltip = (tooltipProps: TooltipContentProps) => (
    <RevenueTooltip {...tooltipProps} isOrders={isOrders} showPrevious={showPrevious && hasPrevious} />
  );

  return (
    <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            {isOrders ? "Xu hướng số đơn hàng theo ngày" : "Xu hướng doanh thu gộp theo ngày"}
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {isOrders
              ? `Diễn biến số đơn hàng trong ${formatInt(dailySeries.length)} ngày · Di chuột hoặc chạm để xem chi tiết đa chiều`
              : `Diễn biến doanh thu gộp theo ngày trong ${formatInt(dailySeries.length)} ngày (trước hoàn tiền; thẻ KPI trên hiển thị doanh thu thuần)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-full bg-stone-100 p-0.5"
            role="group"
            aria-label="Chọn chỉ số biểu đồ"
          >
            <button
              type="button"
              aria-pressed={!isOrders}
              onClick={() => setMetric("revenue")}
              className={`min-h-[30px] rounded-full px-3 text-xs font-medium transition-colors ${
                !isOrders ? "bg-stone-900 text-white shadow-xs" : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Doanh thu
            </button>
            <button
              type="button"
              aria-pressed={isOrders}
              onClick={() => setMetric("orders")}
              className={`min-h-[30px] rounded-full px-3 text-xs font-medium transition-colors ${
                isOrders ? "bg-stone-900 text-white shadow-xs" : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Số đơn
            </button>
          </div>
          <span className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-3 text-xs font-medium text-stone-800">
            <span className="h-2 w-2 rounded-full bg-stone-900" aria-hidden="true" />
            Kỳ hiện tại
          </span>
          {hasPrevious ? (
            <button
              type="button"
              onClick={() => setShowPrevious((v) => !v)}
              aria-pressed={showPrevious}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                showPrevious
                  ? "border-stone-400 bg-stone-100 text-stone-900"
                  : "border-stone-200 bg-white text-stone-500 hover:bg-stone-50 hover:text-stone-700"
              }`}
            >
              <span
                className={`h-0.5 w-3 border-t-2 border-dashed ${
                  showPrevious ? "border-stone-600" : "border-stone-300"
                }`}
                aria-hidden="true"
              />
              Kỳ trước
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-stone-50/70 px-3.5 py-2 text-xs text-stone-600">
        <span>
          Trung bình/ngày:{" "}
          <strong className="font-mono tabular-nums text-stone-900">
            {isOrders ? `${formatInt(avgDaily)} đơn` : formatVnd(avgDaily)}
          </strong>
        </span>
        <span>
          Cao nhất:{" "}
          <strong className="font-mono tabular-nums text-stone-900">
            {isOrders ? `${formatInt(peakPoint.order_count)} đơn` : formatVnd(peakPoint.gross_revenue_vnd)}
          </strong>{" "}
          <span className="text-stone-400">({peakPoint.shortDate})</span>
        </span>
      </div>

      <div className="mt-3 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
        <ComposedChart
          responsive
          data={chartData}
          margin={{ top: 12, right: 12, left: 0, bottom: 4 }}
          style={{ width: "100%", height: 256 }}
        >
          <defs>
            <linearGradient id="komaRevenueArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1c1917" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#1c1917" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
          <XAxis
            dataKey="shortDate"
            tick={{ fontSize: 11, fill: "#78716c" }}
            tickLine={false}
            axisLine={{ stroke: "#e7e5e4" }}
            minTickGap={24}
          />
          <YAxis
            width="auto"
            domain={[0, "auto"]}
            tick={{ fontSize: 11, fill: "#78716c" }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => (isOrders ? `${formatInt(v)}` : formatVndCompact(v))}
          />
          <Tooltip content={renderTooltip} cursor={{ stroke: "#78716c", strokeDasharray: "3 3" }} />
          {showPrevious && hasPrevious ? (
            <Line
              type="monotone"
              dataKey="prevVal"
              name="Kỳ trước"
              stroke="#78716c"
              strokeWidth={1.75}
              strokeDasharray="4 4"
              dot={false}
              activeDot={{ r: 4, fill: "#57534e", stroke: "#ffffff", strokeWidth: 1.5 }}
              isAnimationActive={false}
            />
          ) : null}
          <Area
            type="monotone"
            dataKey="currentVal"
            name={isOrders ? "Số đơn" : "Doanh thu"}
            stroke="#1c1917"
            strokeWidth={2}
            fill="url(#komaRevenueArea)"
            dot={chartData.length <= 14 ? { r: 3, fill: "#1c1917", stroke: "#ffffff", strokeWidth: 1 } : false}
            activeDot={{ r: 5, fill: "#1c1917", stroke: "#ffffff", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </div>
    </section>
  );
}
