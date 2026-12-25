"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Pie,
  PieChart,
  Rectangle,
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
  ChannelBreakdownRowV2,
  OverviewResponseV2,
  WarehouseCode,
} from "@/lib/analytics/contracts";
import { isAnalyticsChannel, isWarehouseCode } from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd, formatVndCompact } from "@/lib/analytics/format";

type BranchBreakdownRowV2 = OverviewResponseV2["branch_breakdown"][number];

interface OverviewChartsProps {
  channelBreakdown: ChannelBreakdownRowV2[];
  branchBreakdown: BranchBreakdownRowV2[];
  activeChannel?: AnalyticsChannel;
  activeWarehouse?: WarehouseCode;
  lockedWarehouseCode?: WarehouseCode;
  onToggleChannel: (channel: AnalyticsChannel) => void;
  onToggleWarehouse: (warehouse: WarehouseCode) => void;
}

const CHANNEL_LABELS: Record<string, string> = {
  WEB: "Website",
  POS: "Tại cửa hàng",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

const CHANNEL_COLORS: Record<string, string> = {
  POS: "#1c1917",
  SHOPEE: "#ea580c",
  TIKTOK: "#0d9488",
  WEB: "#2563eb",
};

const WAREHOUSE_SHORT_LABELS: Record<string, string> = {
  "HUB-HCM": "Kho Tổng TĐ",
  "HCM-Q1": "CH Quận 1",
  "HCM-TD": "CH Thủ Đức",
  "HN-CG": "CH Cầu Giấy",
};

interface ChannelSliceDatum {
  channel: string;
  label: string;
  color: string;
  gross_revenue_vnd: number;
  order_count: number;
  cm1_vnd: number;
  cm1_margin_pct: number;
  share_pct: number;
}

interface BranchBarDatum {
  warehouse_code: string;
  shortLabel: string;
  warehouse_name: string;
  is_hub: boolean;
  net_revenue_vnd: number;
  gross_margin_vnd: number;
  cogs_vnd: number;
  margin_pct: number;
}

function ChannelTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as ChannelSliceDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[210px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: row.color }} />
        <p className="font-semibold text-stone-900">{row.label}</p>
      </div>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Doanh thu</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatVnd(row.gross_revenue_vnd)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Tỷ trọng</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatPct(row.share_pct, 1)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Số đơn hàng</dt>
          <dd className="font-mono tabular-nums text-stone-800">{formatInt(row.order_count)} đơn</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Lợi nhuận sau phí</dt>
          <dd className="font-mono tabular-nums text-emerald-700">
            {formatVnd(row.cm1_vnd)} ({formatPct(row.cm1_margin_pct, 1)})
          </dd>
        </div>
      </dl>
      <p className="mt-2 border-t border-stone-100 pt-1.5 text-[11px] text-stone-500">
        Bấm vào lát cắt để lọc chéo toàn bộ bảng
      </p>
    </div>
  );
}

function BranchTooltip(
  props: TooltipContentProps & { canFilter: boolean },
) {
  const { active, payload, canFilter } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as BranchBarDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[220px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <p className="font-semibold text-stone-900">{row.warehouse_name}</p>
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
            {formatVnd(row.gross_margin_vnd)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Giá vốn hàng bán</dt>
          <dd className="font-mono tabular-nums text-stone-800">{formatVnd(row.cogs_vnd)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Biên lợi nhuận gộp</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatPct(row.margin_pct, 1)}
          </dd>
        </div>
      </dl>
      {canFilter ? (
        <p className="mt-2 border-t border-stone-100 pt-1.5 text-[11px] text-stone-500">
          Bấm vào cột chi nhánh để lọc chéo toàn bộ bảng
        </p>
      ) : null}
    </div>
  );
}

export function OverviewCharts({
  channelBreakdown,
  branchBreakdown,
  activeChannel,
  activeWarehouse,
  lockedWarehouseCode,
  onToggleChannel,
  onToggleWarehouse,
}: OverviewChartsProps) {
  const { channelSlices, totalChannelRevenue } = useMemo(() => {
    const positive = channelBreakdown
      .filter((r) => r.gross_revenue_vnd > 0)
      .sort((a, b) => b.gross_revenue_vnd - a.gross_revenue_vnd);
    const total = positive.reduce((acc, r) => acc + r.gross_revenue_vnd, 0);
    const slices: ChannelSliceDatum[] = positive.map((r) => ({
      channel: r.channel,
      label: CHANNEL_LABELS[r.channel] ?? r.channel,
      color: CHANNEL_COLORS[r.channel] ?? "#57534e",
      gross_revenue_vnd: r.gross_revenue_vnd,
      order_count: r.order_count,
      cm1_vnd: r.cm1_vnd,
      cm1_margin_pct: r.cm1_margin_pct,
      share_pct: total > 0 ? (r.gross_revenue_vnd / total) * 100 : 0,
    }));
    return { channelSlices: slices, totalChannelRevenue: total };
  }, [channelBreakdown]);

  const branchData = useMemo<BranchBarDatum[]>(() => {
    return [...branchBreakdown]
      .sort((a, b) => b.net_revenue_vnd - a.net_revenue_vnd)
      .map((b) => ({
        warehouse_code: b.warehouse_code,
        shortLabel: WAREHOUSE_SHORT_LABELS[b.warehouse_code] ?? b.warehouse_code,
        warehouse_name: b.warehouse_name,
        is_hub: b.is_hub,
        net_revenue_vnd: b.net_revenue_vnd,
        gross_margin_vnd: b.gross_margin_vnd,
        cogs_vnd: b.cogs_vnd,
        margin_pct: b.margin_pct,
      }));
  }, [branchBreakdown]);

  const activeSlice = activeChannel
    ? channelSlices.find((s) => s.channel === activeChannel) ?? null
    : null;
  const canFilterBranch = !lockedWarehouseCode;

  const renderChannelSector = (props: PieSectorShapeProps) => {
    const datum = channelSlices[props.index];
    if (!datum) return <Sector {...props} />;
    const isSelected = activeChannel === datum.channel;
    const isDimmed = Boolean(activeChannel && !isSelected);
    return (
      <Sector
        {...props}
        fill={datum.color}
        fillOpacity={isDimmed ? 0.28 : 1}
        outerRadius={isSelected ? (props.outerRadius ?? 0) + 5 : props.outerRadius}
        stroke="#ffffff"
        strokeWidth={2}
        className="cursor-pointer transition-opacity"
        onClick={() => {
          if (isAnalyticsChannel(datum.channel)) {
            onToggleChannel(datum.channel);
          }
        }}
      />
    );
  };

  const renderRevenueBar = (props: BarShapeProps) => {
    const datum = branchData[props.index];
    const isSelected = Boolean(datum && activeWarehouse === datum.warehouse_code);
    const isDimmed = Boolean(activeWarehouse && datum && !isSelected);
    return (
      <Rectangle
        {...props}
        radius={[6, 6, 0, 0]}
        fill="#1c1917"
        fillOpacity={isDimmed ? 0.28 : 1}
        className={canFilterBranch ? "cursor-pointer transition-opacity" : undefined}
        onClick={() => {
          if (canFilterBranch && datum && isWarehouseCode(datum.warehouse_code)) {
            onToggleWarehouse(datum.warehouse_code);
          }
        }}
      />
    );
  };

  const renderMarginBar = (props: BarShapeProps) => {
    const datum = branchData[props.index];
    const isSelected = Boolean(datum && activeWarehouse === datum.warehouse_code);
    const isDimmed = Boolean(activeWarehouse && datum && !isSelected);
    return (
      <Rectangle
        {...props}
        radius={[6, 6, 0, 0]}
        fill="#0d9488"
        fillOpacity={isDimmed ? 0.28 : 1}
        className={canFilterBranch ? "cursor-pointer transition-opacity" : undefined}
        onClick={() => {
          if (canFilterBranch && datum && isWarehouseCode(datum.warehouse_code)) {
            onToggleWarehouse(datum.warehouse_code);
          }
        }}
      />
    );
  };

  const renderBranchTooltip = (tooltipProps: TooltipContentProps) => (
    <BranchTooltip {...tooltipProps} canFilter={canFilterBranch} />
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Tỷ trọng theo kênh bán</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Bấm trực tiếp vào lát cắt hoặc nhãn kênh để lọc chéo toàn bộ bảng
            </p>
          </div>
          {activeChannel ? (
            <button
              type="button"
              onClick={() => onToggleChannel(activeChannel)}
              className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200"
            >
              Bỏ chọn kênh
            </button>
          ) : null}
        </div>

        {channelSlices.length === 0 ? (
          <p className="mt-6 text-sm text-stone-500">
            Chưa có dữ liệu doanh thu theo kênh cho bộ lọc hiện tại.
          </p>
        ) : (
          <>
            <div className="relative mt-2 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
              <PieChart
                responsive
                style={{ width: "100%", height: 224 }}
              >
                <Pie
                  data={channelSlices}
                  dataKey="gross_revenue_vnd"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="84%"
                  paddingAngle={2}
                  shape={renderChannelSector}
                  isAnimationActive={false}
                />
                <Tooltip content={ChannelTooltip} />
              </PieChart>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-stone-500">
                  {activeSlice ? activeSlice.label : "Tổng doanh thu"}
                </span>
                <span className="mt-0.5 font-mono text-base font-semibold tabular-nums text-stone-900">
                  {formatVndCompact(activeSlice ? activeSlice.gross_revenue_vnd : totalChannelRevenue)}
                </span>
                {activeSlice ? (
                  <span className="text-[11px] font-semibold tabular-nums text-stone-600">
                    {formatPct(activeSlice.share_pct, 1)}
                  </span>
                ) : null}
              </div>
            </div>

            <div
              className="mt-3 flex flex-wrap gap-2"
              role="group"
              aria-label="Lọc chéo theo kênh bán"
            >
              {channelSlices.map((slice) => {
                const isSelected = activeChannel === slice.channel;
                return (
                  <button
                    key={slice.channel}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (isAnalyticsChannel(slice.channel)) {
                        onToggleChannel(slice.channel);
                      }
                    }}
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-xs transition-colors ${
                      isSelected
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: isSelected ? "#ffffff" : slice.color }}
                      aria-hidden="true"
                    />
                    <span className="font-medium">{slice.label}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        isSelected ? "text-stone-200" : "text-stone-500"
                      }`}
                    >
                      {formatPct(slice.share_pct, 1)}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              So sánh chi nhánh: Doanh thu thuần &amp; Lợi nhuận gộp
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              {canFilterBranch
                ? "Kho Tổng TĐ ghi nhận đơn online (Web, Shopee, TikTok); các cửa hàng ghi nhận bán tại quầy (POS) · Bấm cột để lọc chéo"
                : "Đang khóa phạm vi theo chi nhánh được phân quyền"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-stone-900" aria-hidden="true" />
              Doanh thu thuần
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" aria-hidden="true" />
              Lợi nhuận gộp
            </span>
          </div>
        </div>

        {branchData.length === 0 ? (
          <p className="mt-6 text-sm text-stone-500">
            Chưa có dữ liệu so sánh giữa các chi nhánh cho bộ lọc hiện tại.
          </p>
        ) : (
          <>
            <div className="mt-3 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
              <BarChart
                responsive
                data={branchData}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                barGap={6}
                style={{ width: "100%", height: 224 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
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
                  tickFormatter={(v: number) => formatVndCompact(v)}
                />
                <Tooltip content={renderBranchTooltip} cursor={{ fill: "#f5f5f4" }} />
                <Bar
                  dataKey="net_revenue_vnd"
                  name="Doanh thu thuần"
                  shape={renderRevenueBar}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="gross_margin_vnd"
                  name="Lợi nhuận gộp"
                  shape={renderMarginBar}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
              </BarChart>
            </div>

            {canFilterBranch ? (
              <div
                className="mt-3 flex flex-wrap gap-2"
                role="group"
                aria-label="Lọc chéo theo chi nhánh"
              >
                {branchData.map((b) => {
                  const isSelected = activeWarehouse === b.warehouse_code;
                  return (
                    <button
                      key={b.warehouse_code}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        if (isWarehouseCode(b.warehouse_code)) {
                          onToggleWarehouse(b.warehouse_code);
                        }
                      }}
                      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-xs transition-colors ${
                        isSelected
                          ? "border-stone-900 bg-stone-900 text-white"
                          : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100"
                      }`}
                    >
                      <span className="font-medium">{b.shortLabel}</span>
                      <span
                        className={`font-mono tabular-nums ${
                          isSelected ? "text-stone-200" : "text-stone-500"
                        }`}
                      >
                        {formatPct(b.margin_pct, 1)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
