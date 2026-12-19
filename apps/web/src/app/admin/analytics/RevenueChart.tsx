"use client";

import { useMemo, useState } from "react";
import {
  type DailyRevenuePoint,
  formatCompactVnd,
  formatFullDate,
  formatShortDate,
  formatVnd,
  numberFormatter,
} from "./types";

export type ChartGranularity = "D" | "W" | "M";

interface AggregatedPoint {
  key: string;
  label: string;
  fullLabel: string;
  revenueVnd: number;
  orderCount: number;
}

function getIsoWeekKey(isoDate: string): { key: string; label: string } {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() - dayNum + 1);
  const mondayIso = dt.toISOString().slice(0, 10);
  return { key: mondayIso, label: `Tuần ${formatShortDate(mondayIso)}` };
}

function aggregateSeries(
  points: DailyRevenuePoint[],
  granularity: ChartGranularity,
): AggregatedPoint[] {
  if (granularity === "D") {
    return points.map((p) => ({
      key: p.revenue_date,
      label: formatShortDate(p.revenue_date),
      fullLabel: formatFullDate(p.revenue_date),
      revenueVnd: p.gross_revenue_vnd,
      orderCount: p.order_count,
    }));
  }

  const buckets = new Map<string, AggregatedPoint>();
  for (const p of points) {
    let key: string;
    let label: string;
    let fullLabel: string;
    if (granularity === "W") {
      const wk = getIsoWeekKey(p.revenue_date);
      key = wk.key;
      label = formatShortDate(wk.key);
      fullLabel = wk.label;
    } else {
      key = p.revenue_date.slice(0, 7);
      const [y, m] = key.split("-");
      label = `T${m}/${y.slice(2)}`;
      fullLabel = `Tháng ${m}/${y}`;
    }
    const existing = buckets.get(key);
    if (existing) {
      existing.revenueVnd += p.gross_revenue_vnd;
      existing.orderCount += p.order_count;
    } else {
      buckets.set(key, {
        key,
        label,
        fullLabel,
        revenueVnd: p.gross_revenue_vnd,
        orderCount: p.order_count,
      });
    }
  }
  return Array.from(buckets.values());
}

export function RevenueTimeSeriesChart({
  data,
  previousData = [],
  granularity,
  showCompare,
  quickFixLabel,
  onQuickFix,
}: {
  data: DailyRevenuePoint[];
  previousData?: DailyRevenuePoint[];
  granularity: ChartGranularity;
  showCompare: boolean;
  quickFixLabel?: string | null;
  onQuickFix?: () => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const currSeries = useMemo(() => aggregateSeries(data, granularity), [data, granularity]);
  const prevSeries = useMemo(
    () => (showCompare ? aggregateSeries(previousData, granularity) : []),
    [previousData, granularity, showCompare],
  );

  const chart = useMemo(() => {
    const width = 760;
    const height = 246;
    const padLeft = 58;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    if (currSeries.length === 0) {
      return {
        width,
        height,
        padLeft,
        padRight,
        padTop,
        plotW,
        plotH,
        maxRev: 1,
        linePath: "",
        areaPath: "",
        prevLinePath: "",
        coords: [] as Array<{
          x: number;
          y: number;
          point: AggregatedPoint;
          prevPoint: AggregatedPoint | null;
          prevY: number | null;
        }>,
      };
    }

    const allVals = [
      ...currSeries.map((d) => d.revenueVnd),
      ...(showCompare ? prevSeries.map((d) => d.revenueVnd) : []),
    ];
    const rawMax = Math.max(...allVals, 0);
    const maxRev = rawMax > 0 ? rawMax * 1.12 : 1;

    const coords = currSeries.map((point, idx) => {
      const ratioX = currSeries.length === 1 ? 0.5 : idx / (currSeries.length - 1);
      const x = padLeft + ratioX * plotW;
      const y = padTop + plotH - (point.revenueVnd / maxRev) * plotH;
      const prevPoint =
        showCompare && prevSeries.length > 0
          ? prevSeries[Math.min(idx, prevSeries.length - 1)] ?? null
          : null;
      const prevY =
        prevPoint !== null
          ? padTop + plotH - (prevPoint.revenueVnd / maxRev) * plotH
          : null;
      return { x, y, point, prevPoint, prevY };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");

    const prevCoords = coords.filter((c) => c.prevY !== null);
    const prevLinePath =
      showCompare && prevCoords.length > 1
        ? prevCoords
            .map(
              (c, idx) =>
                `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${(c.prevY ?? 0).toFixed(1)}`,
            )
            .join(" ")
        : "";

    const baselineY = padTop + plotH;
    const firstX = coords[0]?.x ?? padLeft;
    const lastX = coords[coords.length - 1]?.x ?? padLeft;
    const areaPath = `${linePath} L ${lastX.toFixed(1)} ${baselineY.toFixed(1)} L ${firstX.toFixed(1)} ${baselineY.toFixed(1)} Z`;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      plotW,
      plotH,
      maxRev,
      linePath,
      areaPath,
      prevLinePath,
      coords,
    };
  }, [currSeries, prevSeries, showCompare]);

  if (currSeries.length === 0) {
    return (
      <div className="flex h-[246px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 px-6 text-center dark:border-zinc-700">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Không có đơn hàng phát sinh cho tổ hợp bộ lọc này.
        </p>
        <p className="max-w-md text-xs text-zinc-500">
          Đơn sàn Shopee / TikTok chỉ xuất từ Kho Tổng (HUB-HCM); đơn tại quầy POS chỉ phát sinh tại
          3 cửa hàng bán lẻ (HCM-Q1, HCM-TD, HN-CG).
        </p>
        {quickFixLabel && onQuickFix && (
          <button
            type="button"
            onClick={onQuickFix}
            className="mt-1 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-900"
          >
            {quickFixLabel}
          </button>
        )}
      </div>
    );
  }

  const active = hoveredIdx !== null ? chart.coords[hoveredIdx] ?? null : null;
  const xLabelIndices = new Set<number>();
  if (currSeries.length <= 6) {
    currSeries.forEach((_, i) => xLabelIndices.add(i));
  } else {
    for (let i = 0; i <= 5; i += 1) {
      xLabelIndices.add(Math.round((i * (currSeries.length - 1)) / 5));
    }
  }

  const tooltipLeftPct = active
    ? Math.min(Math.max((active.x / chart.width) * 100, 16), 84)
    : 50;

  return (
    <div className="relative w-full" onMouseLeave={() => setHoveredIdx(null)}>
      <svg
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        className="h-[246px] w-full overflow-visible"
        role="img"
        aria-label="Biểu đồ xu hướng doanh thu"
      >
        <defs>
          <linearGradient id="komaAreaFillV2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const y = chart.padTop + chart.plotH - tick * chart.plotH;
          return (
            <g key={tick}>
              <line
                x1={chart.padLeft}
                y1={y}
                x2={chart.width - chart.padRight}
                y2={y}
                className="stroke-zinc-200/90 dark:stroke-zinc-800"
                strokeDasharray={tick === 0 ? undefined : "3 4"}
              />
              <text
                x={chart.padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-zinc-500 text-[10px] tabular-nums dark:fill-zinc-400"
              >
                {formatCompactVnd(chart.maxRev * tick)}
              </text>
            </g>
          );
        })}

        <path d={chart.areaPath} fill="url(#komaAreaFillV2)" />

        {chart.prevLinePath && (
          <path
            d={chart.prevLinePath}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1.6}
            strokeDasharray="5 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        <path
          d={chart.linePath}
          fill="none"
          stroke="#4f46e5"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {chart.coords.map((coord, idx) => {
          const isHovered = hoveredIdx === idx;
          const bandW = currSeries.length > 1 ? chart.plotW / (currSeries.length - 1) : chart.plotW;
          return (
            <g key={coord.point.key}>
              {xLabelIndices.has(idx) && (
                <text
                  x={coord.x}
                  y={chart.height - 8}
                  textAnchor="middle"
                  className="fill-zinc-500 text-[10px] tabular-nums dark:fill-zinc-400"
                >
                  {coord.point.label}
                </text>
              )}
              {isHovered && (
                <>
                  <line
                    x1={coord.x}
                    y1={chart.padTop}
                    x2={coord.x}
                    y2={chart.padTop + chart.plotH}
                    className="stroke-indigo-400/70"
                    strokeDasharray="3 3"
                  />
                  {coord.prevY !== null && (
                    <circle
                      cx={coord.x}
                      cy={coord.prevY}
                      r={3.5}
                      className="fill-slate-400 stroke-white dark:stroke-zinc-950"
                      strokeWidth={1.5}
                    />
                  )}
                  <circle
                    cx={coord.x}
                    cy={coord.y}
                    r={4.8}
                    className="fill-indigo-600 stroke-white dark:stroke-zinc-950"
                    strokeWidth={2}
                  />
                </>
              )}
              <rect
                x={coord.x - bandW / 2}
                y={chart.padTop}
                width={Math.max(bandW, 8)}
                height={chart.plotH}
                fill="transparent"
                className="outline-none focus:outline-none"
                onMouseEnter={() => setHoveredIdx(idx)}
              />
            </g>
          );
        })}
      </svg>

      {active && (
        <div
          className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-xl border border-zinc-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-xs dark:border-zinc-700 dark:bg-zinc-900/95"
          style={{ left: `${tooltipLeftPct}%` }}
        >
          <p className="font-semibold text-zinc-900 dark:text-zinc-100">{active.point.fullLabel}</p>
          <p className="mt-0.5 font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
            Kỳ này: {formatVnd(active.point.revenueVnd)}
          </p>
          <p className="text-[11px] text-zinc-500 tabular-nums">
            {numberFormatter.format(active.point.orderCount)} đơn hàng
          </p>
          {active.prevPoint && (
            <p className="mt-1 border-t border-zinc-100 pt-1 text-[11px] text-slate-500 tabular-nums dark:border-zinc-800">
              Kỳ trước ({active.prevPoint.label}): {formatVnd(active.prevPoint.revenueVnd)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
