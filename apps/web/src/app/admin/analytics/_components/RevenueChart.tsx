"use client";

import { useState } from "react";
import type { DailyRevenuePointV2 } from "@/lib/analytics/contracts";
import { formatDateVi, formatInt, formatVnd, formatVndCompact } from "@/lib/analytics/format";

interface RevenueChartProps {
  dailySeries: DailyRevenuePointV2[];
  previousDailySeries?: DailyRevenuePointV2[];
}

const CHART_W = 760;
const CHART_H = 224;
const PAD_LEFT = 58;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 30;
const PLOT_W = CHART_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = CHART_H - PAD_TOP - PAD_BOTTOM;

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function RevenueChart({ dailySeries, previousDailySeries = [] }: RevenueChartProps) {
  const [metric, setMetric] = useState<"revenue" | "orders">("revenue");
  // Default comparison off on dense ranges (>31 days) so the main trend stays easy to read.
  const [showPrevious, setShowPrevious] = useState(
    previousDailySeries.length > 0 && dailySeries.length <= 31,
  );
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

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

  const isOrders = metric === "orders";
  const getVal = (d: DailyRevenuePointV2) => (isOrders ? d.order_count : d.gross_revenue_vnd);

  const hasPrevious = previousDailySeries.length > 0;
  const totalValue = dailySeries.reduce((acc, d) => acc + getVal(d), 0);
  const avgDaily = Math.round(totalValue / dailySeries.length);
  let peakPoint = dailySeries[0];
  for (const d of dailySeries) {
    if (getVal(d) > getVal(peakPoint)) peakPoint = d;
  }

  const maxCurrent = Math.max(...dailySeries.map(getVal), 0);
  const maxPrev =
    showPrevious && hasPrevious
      ? Math.max(...previousDailySeries.map(getVal), 0)
      : 0;
  const maxVal = Math.max(maxCurrent, maxPrev, 1);

  const count = dailySeries.length;
  const xFor = (i: number, total: number) =>
    total <= 1 ? PAD_LEFT + PLOT_W / 2 : PAD_LEFT + (i / (total - 1)) * PLOT_W;
  const yFor = (val: number) => PAD_TOP + PLOT_H - (Math.max(0, val) / maxVal) * PLOT_H;

  const currentPoints = dailySeries.map((d, i) => `${xFor(i, count).toFixed(1)},${yFor(getVal(d)).toFixed(1)}`);
  const areaPath =
    count > 1
      ? `M ${xFor(0, count).toFixed(1)},${(PAD_TOP + PLOT_H).toFixed(1)} L ${currentPoints.join(" L ")} L ${xFor(count - 1, count).toFixed(1)},${(PAD_TOP + PLOT_H).toFixed(1)} Z`
      : "";
  const linePath = `M ${currentPoints.join(" L ")}`;

  const prevPath =
    showPrevious && hasPrevious
      ? `M ${previousDailySeries
          .map(
            (d, i) =>
              `${xFor(i, previousDailySeries.length).toFixed(1)},${yFor(getVal(d)).toFixed(1)}`,
          )
          .join(" L ")}`
      : "";

  const yTicks = [0, 0.5, 1].map((ratio) => ({
    y: PAD_TOP + PLOT_H * (1 - ratio),
    value: Math.round(maxVal * ratio),
  }));

  const labelStep = Math.max(1, Math.ceil(count / 6));
  const activePoint = activeIndex !== null ? dailySeries[activeIndex] ?? null : null;

  return (
    <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            {isOrders ? "Biểu đồ số đơn theo ngày" : "Biểu đồ doanh thu theo ngày"}
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Diễn biến {isOrders ? "số đơn hàng" : "doanh thu"} trong {formatInt(count)} ngày · Di chuột hoặc chạm để xem chi tiết từng ngày
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-stone-100 p-0.5" role="group" aria-label="Chọn chỉ số biểu đồ">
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

      {activePoint ? (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs text-stone-700"
        >
          <span className="font-semibold text-stone-900">
            Ngày {formatDateVi(activePoint.revenue_date)}
          </span>
          <span>
            Doanh thu:{" "}
            <strong className="font-mono tabular-nums text-stone-900">
              {formatVnd(activePoint.gross_revenue_vnd)}
            </strong>
          </span>
          <span>
            Số đơn:{" "}
            <strong className="font-mono tabular-nums text-stone-900">
              {formatInt(activePoint.order_count)}
            </strong>
          </span>
          <span>
            Giảm giá:{" "}
            <strong className="font-mono tabular-nums text-stone-900">
              {formatVnd(activePoint.discount_total_vnd)}
            </strong>
          </span>
        </div>
      ) : (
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
            <span className="text-stone-400">({formatShortDate(peakPoint.revenue_date)})</span>
          </span>
        </div>
      )}

      <div className="mt-3 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          className="h-auto w-full min-w-[320px] select-none"
          role="img"
          aria-label={isOrders ? "Biểu đồ đường số đơn hàng theo ngày" : "Biểu đồ đường doanh thu gộp theo ngày"}
          onMouseLeave={() => setActiveIndex(null)}
        >
          <defs>
            <linearGradient id="komaRevenueArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1c1917" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#1c1917" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((t) => (
            <g key={t.value}>
              <line
                x1={PAD_LEFT}
                x2={CHART_W - PAD_RIGHT}
                y1={t.y}
                y2={t.y}
                stroke="#e7e5e4"
                strokeWidth="1"
                strokeDasharray={t.value === 0 ? undefined : "3 3"}
              />
              <text
                x={PAD_LEFT - 10}
                y={t.y + 4}
                textAnchor="end"
                className="fill-stone-400 text-[10px] font-mono"
              >
                {isOrders ? `${formatInt(t.value)} đơn` : formatVndCompact(t.value)}
              </text>
            </g>
          ))}

          {areaPath ? <path d={areaPath} fill="url(#komaRevenueArea)" /> : null}

          {prevPath ? (
            <path
              d={prevPath}
              fill="none"
              stroke="#a8a29e"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
          ) : null}

          <path
            d={linePath}
            fill="none"
            stroke="#1c1917"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {dailySeries.map((d, i) => {
            const x = xFor(i, count);
            const y = yFor(getVal(d));
            const isActive = activeIndex === i;
            const showLabel = i === 0 || i === count - 1 || i % labelStep === 0;
            const hitW = count > 1 ? Math.max(10, PLOT_W / (count - 1)) : PLOT_W;

            return (
              <g key={d.revenue_date}>
                {isActive ? (
                  <line
                    x1={x}
                    x2={x}
                    y1={PAD_TOP}
                    y2={PAD_TOP + PLOT_H}
                    stroke="#a8a29e"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                ) : null}
                <circle
                  cx={x}
                  cy={y}
                  r={isActive ? 4.5 : count <= 14 ? 3 : 0}
                  fill="#1c1917"
                  stroke="#ffffff"
                  strokeWidth={isActive ? 2 : 1}
                />
                {showLabel ? (
                  <text
                    x={x}
                    y={CHART_H - 8}
                    textAnchor={i === 0 ? "start" : i === count - 1 ? "end" : "middle"}
                    className="fill-stone-400 text-[10px] font-mono"
                  >
                    {formatShortDate(d.revenue_date)}
                  </text>
                ) : null}
                <rect
                  x={x - hitW / 2}
                  y={PAD_TOP}
                  width={hitW}
                  height={PLOT_H}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setActiveIndex(i)}
                  onFocus={() => setActiveIndex(i)}
                  tabIndex={0}
                  aria-label={`${d.revenue_date}: ${formatVnd(d.gross_revenue_vnd)}, ${formatInt(d.order_count)} đơn`}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
