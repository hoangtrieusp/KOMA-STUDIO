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
import type { AnomalyAlertItemV2 } from "@/lib/analytics/contracts";
import { formatInt, formatPct } from "@/lib/analytics/format";

interface RiskChartsProps {
  alerts: AnomalyAlertItemV2[];
  openAlertsCount: number;
  selectedSeverity: string | null;
  selectedAnomalyType: string | null;
  onToggleSeverity: (severity: string) => void;
  onToggleAnomalyType: (anomalyType: string) => void;
  formatAnomalyLabel: (raw: string) => string;
}

const SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

const SEVERITY_META: Record<string, { label: string; color: string }> = {
  CRITICAL: { label: "Nghiêm trọng", color: "#be123c" },
  HIGH: { label: "Cao", color: "#c2410c" },
  MEDIUM: { label: "Trung bình", color: "#1d4ed8" },
  LOW: { label: "Thấp", color: "#57534e" },
};

interface CategoryBarDatum {
  anomaly_type: string;
  label: string;
  shortLabel: string;
  count: number;
  openCount: number;
  avgScore: number;
  topSeverity: string;
  color: string;
}

interface SeveritySliceDatum {
  severity: string;
  label: string;
  color: string;
  count: number;
  openCount: number;
  share_pct: number;
}

function truncateLabel(text: string, maxLen = 26): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function normalizeScore100(score: number): number {
  return score <= 1 ? Math.round(score * 100) : Math.round(score);
}

function isOpenAlert(status: string): boolean {
  const upper = status.toUpperCase();
  return upper === "OPEN" || upper === "REVIEWING";
}

function CategoryTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as CategoryBarDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[225px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <p className="font-semibold text-stone-900">{row.label}</p>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Số cảnh báo ghi nhận</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatInt(row.count)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Đang chờ xử lý</dt>
          <dd className="font-mono font-semibold tabular-nums text-rose-700">
            {formatInt(row.openCount)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Điểm rủi ro trung bình</dt>
          <dd className="font-mono tabular-nums text-stone-800">{row.avgScore} / 100</dd>
        </div>
      </dl>
      <p className="mt-2 border-t border-stone-100 pt-1.5 text-[11px] text-stone-500">
        Bấm vào cột để lọc chéo danh sách cảnh báo bên dưới
      </p>
    </div>
  );
}

function SeverityTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as SeveritySliceDatum | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[200px] rounded-xl border border-stone-200 bg-white/98 p-3 text-xs shadow-lg backdrop-blur-xs">
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: row.color }} />
        <p className="font-semibold text-stone-900">Mức độ: {row.label}</p>
      </div>
      <dl className="mt-2 space-y-1 text-stone-600">
        <div className="flex items-center justify-between gap-4">
          <dt>Số cảnh báo</dt>
          <dd className="font-mono font-semibold tabular-nums text-stone-900">
            {formatInt(row.count)} ({formatPct(row.share_pct, 1)})
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt>Chờ xử lý</dt>
          <dd className="font-mono font-semibold tabular-nums text-rose-700">
            {formatInt(row.openCount)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 border-t border-stone-100 pt-1.5 text-[11px] text-stone-500">
        Bấm vào lát cắt để lọc chéo theo mức độ
      </p>
    </div>
  );
}

export function RiskCharts({
  alerts,
  openAlertsCount,
  selectedSeverity,
  selectedAnomalyType,
  onToggleSeverity,
  onToggleAnomalyType,
  formatAnomalyLabel,
}: RiskChartsProps) {
  const categoryData = useMemo<CategoryBarDatum[]>(() => {
    const map = new Map<
      string,
      { count: number; openCount: number; scoreSum: number; maxRank: number; topSeverity: string }
    >();
    const rankOf = (sev: string) => {
      const idx = SEVERITY_ORDER.indexOf(sev as (typeof SEVERITY_ORDER)[number]);
      return idx === -1 ? 99 : idx;
    };

    for (const alert of alerts) {
      const key = alert.anomaly_type.trim().toLowerCase();
      const sev = (alert.severity ?? "LOW").toUpperCase();
      const cur = map.get(key) ?? {
        count: 0,
        openCount: 0,
        scoreSum: 0,
        maxRank: 99,
        topSeverity: sev,
      };
      cur.count += 1;
      if (isOpenAlert(alert.status)) cur.openCount += 1;
      cur.scoreSum += normalizeScore100(alert.score);
      if (rankOf(sev) < cur.maxRank) {
        cur.maxRank = rankOf(sev);
        cur.topSeverity = sev;
      }
      map.set(key, cur);
    }

    return Array.from(map.entries())
      .map(([anomaly_type, info]) => {
        const label = formatAnomalyLabel(anomaly_type);
        return {
          anomaly_type,
          label,
          shortLabel: truncateLabel(label, 24),
          count: info.count,
          openCount: info.openCount,
          avgScore: info.count > 0 ? Math.round(info.scoreSum / info.count) : 0,
          topSeverity: info.topSeverity,
          color: SEVERITY_META[info.topSeverity]?.color ?? "#1c1917",
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [alerts, formatAnomalyLabel]);

  const severitySlices = useMemo<SeveritySliceDatum[]>(() => {
    const alertCounts: Record<string, { total: number; open: number }> = {};
    for (const alert of alerts) {
      const sev = (alert.severity ?? "LOW").toUpperCase();
      if (!alertCounts[sev]) alertCounts[sev] = { total: 0, open: 0 };
      alertCounts[sev].total += 1;
      if (isOpenAlert(alert.status)) alertCounts[sev].open += 1;
    }

    const raw = SEVERITY_ORDER.map((sev) => ({
      severity: sev,
      label: SEVERITY_META[sev].label,
      color: SEVERITY_META[sev].color,
      count: alertCounts[sev]?.total ?? 0,
      openCount: alertCounts[sev]?.open ?? 0,
    })).filter((s) => s.count > 0);

    const total = raw.reduce((acc, r) => acc + r.count, 0);
    return raw.map((r) => ({
      ...r,
      share_pct: total > 0 ? (r.count / total) * 100 : 0,
    }));
  }, [alerts]);

  const activeSeveritySlice = selectedSeverity
    ? severitySlices.find((s) => s.severity === selectedSeverity) ?? null
    : null;

  const renderCategoryBar = (props: BarShapeProps) => {
    const datum = categoryData[props.index];
    const isSelected = Boolean(datum && selectedAnomalyType === datum.anomaly_type);
    const isDimmed = Boolean(selectedAnomalyType && datum && !isSelected);
    return (
      <Rectangle
        {...props}
        radius={[0, 6, 6, 0]}
        fill={datum?.color ?? "#1c1917"}
        fillOpacity={isDimmed ? 0.28 : 1}
        className="cursor-pointer transition-opacity"
        onClick={() => {
          if (datum) onToggleAnomalyType(datum.anomaly_type);
        }}
      />
    );
  };

  const renderSeveritySector = (props: PieSectorShapeProps) => {
    const slice = severitySlices[props.index];
    if (!slice) return <Sector {...props} />;
    const isSelected = selectedSeverity === slice.severity;
    const isDimmed = Boolean(selectedSeverity && !isSelected);
    return (
      <Sector
        {...props}
        fill={slice.color}
        fillOpacity={isDimmed ? 0.28 : 1}
        outerRadius={isSelected ? (props.outerRadius ?? 0) + 5 : props.outerRadius}
        stroke="#ffffff"
        strokeWidth={2}
        className="cursor-pointer transition-opacity"
        onClick={() => onToggleSeverity(slice.severity)}
      />
    );
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Phân bổ sự cố an toàn vận hành theo nhóm
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Thanh toán lỗi, hủy đơn bất thường, bom hàng COD, lạm dụng mã giảm giá &amp; click ảo · Bấm cột để lọc chéo bảng
            </p>
          </div>
          {selectedAnomalyType ? (
            <button
              type="button"
              onClick={() => onToggleAnomalyType(selectedAnomalyType)}
              className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200"
            >
              Bỏ chọn nhóm
            </button>
          ) : null}
        </div>

        {categoryData.length === 0 ? (
          <p className="mt-6 text-sm text-stone-500">
            Chưa ghi nhận nhóm sự cố bất thường nào trong cửa sổ giám sát hiện tại.
          </p>
        ) : (
          <>
            <div className="mt-3 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
              <BarChart
                responsive
                layout="vertical"
                data={categoryData}
                margin={{ top: 4, right: 18, left: 4, bottom: 4 }}
                style={{ width: "100%", height: Math.max(210, categoryData.length * 40) }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, "auto"]}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#78716c" }}
                  tickLine={false}
                  axisLine={{ stroke: "#e7e5e4" }}
                />
                <YAxis
                  type="category"
                  dataKey="shortLabel"
                  width={156}
                  tick={{ fontSize: 11, fill: "#44403c" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={CategoryTooltip} cursor={{ fill: "#f5f5f4" }} />
                <Bar
                  dataKey="count"
                  name="Số cảnh báo"
                  shape={renderCategoryBar}
                  barSize={20}
                  isAnimationActive={false}
                />
              </BarChart>
            </div>

            <div
              className="mt-3 flex flex-wrap gap-2"
              role="group"
              aria-label="Lọc chéo theo nhóm sự cố vận hành"
            >
              {categoryData.map((item) => {
                const isSelected = selectedAnomalyType === item.anomaly_type;
                return (
                  <button
                    key={item.anomaly_type}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleAnomalyType(item.anomaly_type)}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors ${
                      isSelected
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: isSelected ? "#ffffff" : item.color }}
                      aria-hidden="true"
                    />
                    <span className="font-medium">{item.label}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        isSelected ? "text-stone-200" : "text-stone-500"
                      }`}
                    >
                      {formatInt(item.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Phân tầng mức độ nghiêm trọng
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Đồng bộ trên {formatInt(alerts.length)} cảnh báo gần nhất ({formatInt(openAlertsCount)} đang mở) · Bấm để lọc chéo
            </p>
          </div>
          {selectedSeverity ? (
            <button
              type="button"
              onClick={() => onToggleSeverity(selectedSeverity)}
              className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200"
            >
              Bỏ chọn mức độ
            </button>
          ) : null}
        </div>

        {severitySlices.length === 0 ? (
          <p className="mt-6 text-sm text-stone-500">
            Hiện chưa có cảnh báo phân tầng trong hệ thống.
          </p>
        ) : (
          <>
            <div className="relative mt-2 min-w-0 w-full" style={{ touchAction: "pan-y" }}>
              <PieChart responsive style={{ width: "100%", height: 220 }}>
                <Pie
                  data={severitySlices}
                  dataKey="count"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="84%"
                  paddingAngle={2}
                  shape={renderSeveritySector}
                  isAnimationActive={false}
                />
                <Tooltip content={SeverityTooltip} />
              </PieChart>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-stone-500">
                  {activeSeveritySlice ? activeSeveritySlice.label : "Trong mẫu"}
                </span>
                <span className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-stone-900">
                  {formatInt(activeSeveritySlice ? activeSeveritySlice.count : alerts.length)}
                </span>
                {activeSeveritySlice ? (
                  <span className="text-[11px] font-semibold tabular-nums text-stone-600">
                    {formatPct(activeSeveritySlice.share_pct, 1)}
                  </span>
                ) : (
                  <span className="text-[10px] text-stone-500">
                    {formatInt(openAlertsCount)} đang mở
                  </span>
                )}
              </div>
            </div>

            <div
              className="mt-3 flex flex-wrap gap-2"
              role="group"
              aria-label="Lọc chéo theo mức độ nghiêm trọng"
            >
              {severitySlices.map((slice) => {
                const isSelected = selectedSeverity === slice.severity;
                return (
                  <button
                    key={slice.severity}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleSeverity(slice.severity)}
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
                      {formatInt(slice.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
