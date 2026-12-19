"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Filter,
  Link2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { AiOpsPanels } from "./AiOpsPanels";

type DateRangeDays = 30 | 90 | 180 | 540;
type ChannelCode = "ALL" | "WEB" | "SHOPEE" | "POS" | "TIKTOK";
type BranchCode = "ALL" | "HUB-HCM" | "HCM-Q1" | "HCM-TD" | "HN-CG";

interface FilterState {
  days: DateRangeDays;
  channel: ChannelCode;
  warehouseCode: BranchCode;
  utmSource: string;
}

interface OverviewKPIs {
  gross_revenue_vnd: number;
  net_revenue_vnd: number;
  cogs_vnd: number;
  gross_margin_vnd: number;
  gross_margin_pct: number;
  marketplace_fee_vnd: number;
  tax_withheld_vnd: number;
  order_count: number;
  aov_vnd: number;
}

interface DailyRevenuePoint {
  revenue_date: string;
  order_count: number;
  gross_subtotal_vnd: number;
  discount_total_vnd: number;
  gross_revenue_vnd: number;
}

interface ChannelBreakdownItem {
  channel: string;
  order_count: number;
  gross_subtotal_vnd: number;
  discount_total_vnd: number;
  gross_revenue_vnd: number;
  fee_vnd: number;
  tax_withheld_vnd: number;
  net_payout_vnd: number;
}

interface BranchBreakdownItem {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  net_revenue_vnd: number;
  cogs_vnd: number;
  gross_margin_vnd: number;
  margin_pct: number;
}

interface OverviewResponse {
  start_date: string | null;
  end_date: string | null;
  channel: string | null;
  warehouse_code: string | null;
  kpis: OverviewKPIs;
  daily_series: DailyRevenuePoint[];
  channel_breakdown: ChannelBreakdownItem[];
  branch_breakdown: BranchBreakdownItem[];
}

interface FunnelTotals {
  page_views: number;
  product_views: number;
  add_to_carts: number;
  begin_checkouts: number;
  purchases: number;
}

interface FunnelConversionRates {
  view_to_product_pct: number;
  product_to_cart_pct: number;
  cart_to_checkout_pct: number;
  checkout_to_purchase_pct: number;
  overall_conversion_pct: number;
}

interface UtmBreakdownItem {
  utm_source: string;
  page_views: number;
  product_views: number;
  add_to_carts: number;
  begin_checkouts: number;
  purchases: number;
  conversion_rate_pct: number;
}

interface AffiliatePartnerItem {
  id: string;
  code: string;
  display_name: string;
  commission_rate_bps: number;
  status: string;
}

interface FunnelResponse {
  totals: FunnelTotals;
  conversion_rates: FunnelConversionRates;
  utm_breakdown: UtmBreakdownItem[];
  affiliate_partners: AffiliatePartnerItem[];
}

interface WarehouseHealthItem {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  total_skus: number;
  stockout_skus: number;
  low_stock_skus: number;
  inventory_value_vnd: number;
}

interface SkuForecastItem {
  variant_id: string;
  product_id?: string | null;
  sku: string;
  product_name: string;
  size: string | null;
  color: string | null;
  warehouse_code: string;
  warehouse_name: string;
  units_sold_7d: number;
  net_sales_7d_vnd: number;
  forecast_28d_q10: number;
  forecast_28d_q50: number;
  forecast_28d_q90: number;
}

interface ForecastResponse {
  warehouse_code: string | null;
  limit: number;
  warehouse_health: WarehouseHealthItem[];
  top_sku_forecasts: SkuForecastItem[];
}

interface AnomalyAlertItem {
  id: string;
  entity_type: string;
  warehouse_code: string | null;
  anomaly_type: string;
  severity: string;
  score: number;
  status: string;
  model_version: string | null;
  scored_at: string;
  explanation_json: Record<string, unknown>;
}

interface SecurityHealthResponse {
  open_alerts_count: number;
  severity_counts: Record<string, number>;
  alerts: AnomalyAlertItem[];
  order_cancel_rate_pct: number;
  order_return_rate_pct: number;
  payment_failure_rate_pct: number;
  audit_events_count: number;
  audit_chain_intact: boolean;
  runtime_rss_mb: number;
  runtime_cgroup_mb: number;
  rss_limit_mb: number;
}

const DATE_RANGE_OPTIONS: ReadonlyArray<{ value: DateRangeDays; label: string }> = [
  { value: 30, label: "30 ngày" },
  { value: 90, label: "90 ngày" },
  { value: 180, label: "180 ngày" },
  { value: 540, label: "Toàn bộ 540 ngày" },
];

const CHANNEL_OPTIONS: ReadonlyArray<ChannelCode> = [
  "ALL",
  "WEB",
  "SHOPEE",
  "POS",
  "TIKTOK",
];

const BRANCH_OPTIONS: ReadonlyArray<BranchCode> = [
  "ALL",
  "HUB-HCM",
  "HCM-Q1",
  "HCM-TD",
  "HN-CG",
];

const DEFAULT_FILTERS: FilterState = {
  days: 90,
  channel: "ALL",
  warehouseCode: "ALL",
  utmSource: "ALL",
};

const vndFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat("vi-VN");

function formatVnd(value: number): string {
  return vndFormatter.format(Number.isFinite(value) ? value : 0);
}

function formatCompactVnd(value: number): string {
  if (!Number.isFinite(value)) return "0 đ";
  if (Math.abs(value) >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(2)} tỷ`;
  }
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)} tr`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return `${Math.round(value)} đ`;
}

function formatPct(value: number): string {
  return `${(Number.isFinite(value) ? value : 0).toFixed(1)}%`;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate;
}

function formatFullDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate;
}

function computeDateWindow(days: DateRangeDays): {
  startDate: string | null;
  endDate: string | null;
} {
  if (days >= 540) {
    return { startDate: null, endDate: null };
  }
  const end = new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

async function fetchBffJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "GET",
    credentials: "include",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${path})`);
  }
  return (await res.json()) as T;
}

function getChannelBarColor(channel: string): string {
  switch (channel.toUpperCase()) {
    case "WEB":
      return "bg-indigo-600 dark:bg-indigo-500";
    case "SHOPEE":
      return "bg-orange-500 dark:bg-orange-400";
    case "POS":
      return "bg-emerald-600 dark:bg-emerald-500";
    case "TIKTOK":
      return "bg-zinc-900 dark:bg-zinc-200";
    default:
      return "bg-sky-600 dark:bg-sky-500";
  }
}

const WAREHOUSE_DISPLAY_NAMES: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức (Trung tâm)",
  "HCM-Q1": "Chi nhánh Quận 1",
  "HN-CG": "Chi nhánh Cầu Giấy",
  "HCM-TD": "Chi nhánh Thủ Đức",
};

const ANOMALY_TYPE_LABELS: Record<string, string> = {
  cod_refusal_ring: "Nghi vấn cụm bom hàng COD",
  voucher_splitting_race: "Nghi vấn tách đơn trục lợi mã giảm giá",
  voucher_abuse: "Nghi vấn lạm dụng mã giảm giá",
  pos_discount_abuse: "Chiết khấu tại quầy bất thường",
  pos_discount_anomaly: "Chiết khấu tại quầy bất thường",
  contextual_pos_discount: "Chiết khấu tại quầy bất thường",
  inventory_shrinkage: "Hao hụt tồn kho bất thường",
  slow_drift_shrinkage: "Hao hụt tồn kho âm thầm theo thời gian",
};

const SEVERITY_LABELS: Record<string, string> = {
  CRITICAL: "Nghiêm trọng",
  HIGH: "Cao",
  MEDIUM: "Trung bình",
  LOW: "Thấp",
};

const FEATURE_LABELS: Record<string, string> = {
  user_order_burst_15m: "Tần suất đặt đơn (15 phút)",
  voucher_discount_ratio: "Tỷ lệ giảm giá mã ưu đãi",
  ip_cod_refusal_rate_30d: "Tỷ lệ bom hàng COD theo IP (30 ngày)",
  order_value_vnd: "Giá trị đơn hàng",
  transfer_discrepancy_cusum: "Chênh lệch điều chuyển tích lũy",
  warehouse_shrinkage_rate: "Tỷ lệ hao hụt kho",
  cashier_discount_zscore_30d: "Độ lệch chiết khấu thu ngân (30 ngày)",
  discount_vnd: "Mức chiết khấu",
  ip_prior_orders_30d: "Số đơn cùng IP (30 ngày)",
  addr_prior_unique_users_30d: "Số tài khoản trùng địa chỉ (30 ngày)",
  user_orders_10m: "Số đơn trong 10 phút",
  cashier_discount_ratio: "Tỷ lệ chiết khấu thu ngân",
};

function formatWarehouseName(code: string, fallback: string): string {
  return WAREHOUSE_DISPLAY_NAMES[code] ?? fallback;
}

function formatPartnerName(name: string): string {
  return name.replace(/\bThu Duc\b/g, "Thủ Đức");
}

function extractReasonVi(explanation: Record<string, unknown>): string {
  const raw = explanation.reason_vi;
  if (typeof raw === "string" && raw.trim().length > 0) return raw;
  return "Phát hiện sai lệch hành vi bất thường so với phân phối lịch sử.";
}

function extractTopFeatures(explanation: Record<string, unknown>): string[] {
  const raw = explanation.top_features;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string").slice(0, 4);
}

function RevenueTimeSeriesChart({ data }: { data: DailyRevenuePoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const width = 760;
    const height = 240;
    const padLeft = 58;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    if (data.length === 0) {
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
        coords: [] as Array<{ x: number; y: number; point: DailyRevenuePoint }>,
      };
    }

    const rawMax = Math.max(...data.map((d) => d.gross_revenue_vnd), 0);
    const maxRev = rawMax > 0 ? rawMax * 1.12 : 1;

    const coords = data.map((point, idx) => {
      const ratioX = data.length === 1 ? 0.5 : idx / (data.length - 1);
      const x = padLeft + ratioX * plotW;
      const y = padTop + plotH - (point.gross_revenue_vnd / maxRev) * plotH;
      return { x, y, point };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");

    const baselineY = padTop + plotH;
    const firstX = coords[0]?.x ?? padLeft;
    const lastX = coords[coords.length - 1]?.x ?? padLeft;
    const areaPath = `${linePath} L ${lastX.toFixed(1)} ${baselineY.toFixed(1)} L ${firstX.toFixed(1)} ${baselineY.toFixed(1)} Z`;

    return { width, height, padLeft, padRight, padTop, plotW, plotH, maxRev, linePath, areaPath, coords };
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-xl border border-dashed border-zinc-300 text-sm text-zinc-500 dark:border-zinc-700">
        Chưa có dữ liệu doanh thu theo ngày cho bộ lọc hiện tại.
      </div>
    );
  }

  const active = hoveredIdx !== null ? chart.coords[hoveredIdx] ?? null : null;
  const xLabelIndices = new Set<number>();
  if (data.length <= 6) {
    data.forEach((_, i) => xLabelIndices.add(i));
  } else {
    for (let i = 0; i <= 5; i += 1) {
      xLabelIndices.add(Math.round((i * (data.length - 1)) / 5));
    }
  }

  const tooltipLeftPct = active
    ? Math.min(Math.max((active.x / chart.width) * 100, 14), 86)
    : 50;

  return (
    <div className="relative w-full" onMouseLeave={() => setHoveredIdx(null)}>
      <svg
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        className="h-[240px] w-full overflow-visible"
        role="img"
        aria-label="Biểu đồ xu hướng doanh thu theo ngày"
      >
        <defs>
          <linearGradient id="komaAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.02" />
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
                className="stroke-zinc-200 dark:stroke-zinc-800"
                strokeDasharray={tick === 0 ? undefined : "4 4"}
              />
              <text
                x={chart.padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-zinc-500 text-[10px] dark:fill-zinc-400"
              >
                {formatCompactVnd(chart.maxRev * tick)}
              </text>
            </g>
          );
        })}

        <path d={chart.areaPath} fill="url(#komaAreaFill)" />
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
          const bandW = data.length > 1 ? chart.plotW / (data.length - 1) : chart.plotW;
          return (
            <g key={coord.point.revenue_date}>
              {xLabelIndices.has(idx) && (
                <text
                  x={coord.x}
                  y={chart.height - 8}
                  textAnchor="middle"
                  className="fill-zinc-500 text-[10px] dark:fill-zinc-400"
                >
                  {formatShortDate(coord.point.revenue_date)}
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
                  <circle
                    cx={coord.x}
                    cy={coord.y}
                    r={5}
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
                onMouseEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                tabIndex={0}
              />
            </g>
          );
        })}
      </svg>

      {active && (
        <div
          className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-xl border border-zinc-200 bg-white/95 px-3 py-2 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-900/95"
          style={{ left: `${tooltipLeftPct}%` }}
        >
          <p className="font-semibold">{formatFullDate(active.point.revenue_date)}</p>
          <p className="text-indigo-600 dark:text-indigo-400">
            {formatVnd(active.point.gross_revenue_vnd)}
          </p>
          <p className="text-zinc-500 dark:text-zinc-400">
            {numberFormatter.format(active.point.order_count)} đơn hàng
          </p>
        </div>
      )}
    </div>
  );
}

export default function AnalyticsDashboardClient() {
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedForecastProductId, setSelectedForecastProductId] = useState<string | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [funnel, setFunnel] = useState<FunnelResponse | null>(null);
  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [security, setSecurity] = useState<SecurityHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  const fetchAll = useCallback(async (active: FilterState, signal: AbortSignal) => {
    const { startDate, endDate } = computeDateWindow(active.days);

    const overviewQs = new URLSearchParams();
    if (startDate) overviewQs.set("start_date", startDate);
    if (endDate) overviewQs.set("end_date", endDate);
    if (active.channel !== "ALL") overviewQs.set("channel", active.channel);
    if (active.warehouseCode !== "ALL") overviewQs.set("warehouse_code", active.warehouseCode);

    const funnelQs = new URLSearchParams();
    if (startDate) funnelQs.set("start_date", startDate);
    if (endDate) funnelQs.set("end_date", endDate);
    if (active.utmSource !== "ALL") funnelQs.set("utm_source", active.utmSource);

    const forecastQs = new URLSearchParams({ limit: "12" });
    if (active.warehouseCode !== "ALL") forecastQs.set("warehouse_code", active.warehouseCode);

    const results = await Promise.allSettled([
      fetchBffJson<OverviewResponse>(`/api/backend/api/v1/analytics/overview?${overviewQs}`, signal),
      fetchBffJson<FunnelResponse>(`/api/backend/api/v1/analytics/funnel?${funnelQs}`, signal),
      fetchBffJson<ForecastResponse>(`/api/backend/api/v1/analytics/forecast?${forecastQs}`, signal),
      fetchBffJson<SecurityHealthResponse>("/api/backend/api/v1/analytics/security-health?limit=10", signal),
    ]);

    if (signal.aborted) return;

    const nextErrors: string[] = [];
    const [ov, fn, fc, sec] = results;

    if (ov.status === "fulfilled") setOverview(ov.value);
    else nextErrors.push(`Overview: ${ov.reason instanceof Error ? ov.reason.message : "Lỗi kết nối"}`);

    if (fn.status === "fulfilled") setFunnel(fn.value);
    else nextErrors.push(`Funnel: ${fn.reason instanceof Error ? fn.reason.message : "Lỗi kết nối"}`);

    if (fc.status === "fulfilled") setForecast(fc.value);
    else nextErrors.push(`Forecast: ${fc.reason instanceof Error ? fc.reason.message : "Lỗi kết nối"}`);

    if (sec.status === "fulfilled") setSecurity(sec.value);
    else nextErrors.push(`Security: ${sec.reason instanceof Error ? sec.reason.message : "Lỗi kết nối"}`);

    setErrors(nextErrors);
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      void fetchAll(filters, controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [filters, refreshTick, fetchAll]);

  const hasActiveFilters =
    filters.days !== DEFAULT_FILTERS.days ||
    filters.channel !== "ALL" ||
    filters.warehouseCode !== "ALL" ||
    filters.utmSource !== "ALL";

  const utmOptions = useMemo(() => {
    const set = new Set<string>(["ALL"]);
    funnel?.utm_breakdown.forEach((item) => set.add(item.utm_source));
    if (filters.utmSource !== "ALL") set.add(filters.utmSource);
    return Array.from(set);
  }, [funnel, filters.utmSource]);

  const maxChannelRev = useMemo(() => {
    if (!overview || overview.channel_breakdown.length === 0) return 1;
    return Math.max(...overview.channel_breakdown.map((c) => c.gross_revenue_vnd), 1);
  }, [overview]);

  const inventoryByCode = useMemo(() => {
    const map = new Map<string, WarehouseHealthItem>();
    forecast?.warehouse_health.forEach((w) => map.set(w.warehouse_code, w));
    return map;
  }, [forecast]);

  const funnelSteps = useMemo(() => {
    if (!funnel) return [];
    const t = funnel.totals;
    const r = funnel.conversion_rates;
    return [
      { key: "page_views", label: "Xem trang", count: t.page_views, ratePct: t.page_views > 0 ? 100 : 0 },
      { key: "product_views", label: "Xem sản phẩm", count: t.product_views, ratePct: r.view_to_product_pct },
      { key: "add_to_carts", label: "Thêm vào giỏ", count: t.add_to_carts, ratePct: r.product_to_cart_pct },
      { key: "begin_checkouts", label: "Bắt đầu thanh toán", count: t.begin_checkouts, ratePct: r.cart_to_checkout_pct },
      { key: "purchases", label: "Hoàn tất đơn hàng", count: t.purchases, ratePct: r.checkout_to_purchase_pct },
    ];
  }, [funnel]);

  const forecastProductOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ productId: string; sku: string; productName: string }> = [];
    for (const item of forecast?.top_sku_forecasts ?? []) {
      if (!item.product_id || seen.has(item.product_id)) continue;
      seen.add(item.product_id);
      options.push({
        productId: item.product_id,
        sku: item.sku,
        productName: item.product_name,
      });
    }
    return options.slice(0, 6);
  }, [forecast]);

  const rssLimit = security?.rss_limit_mb ?? 380;
  const rssCurrent = security?.runtime_rss_mb ?? 0;
  const rssPct = Math.min(Math.max((rssCurrent / Math.max(rssLimit, 1)) * 100, 0), 100);
  const isRssHealthy = rssCurrent < rssLimit;

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-indigo-600 uppercase dark:text-indigo-400">
            KOMA STUDIO · Hệ thống Phân tích &amp; Vận hành
          </p>
          <h1 className="text-2xl font-bold tracking-tight">
            Bảng điều khiển Phân tích Đa kênh
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setRefreshTick((n) => n + 1)}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium shadow-xs transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Làm mới dữ liệu
        </button>
      </header>

      {/* Dynamic Filter Bar */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 uppercase">
            <Filter className="h-4 w-4" />
            Bộ lọc
          </div>

          <label className="flex items-center gap-1.5 text-sm">
            <Calendar className="h-4 w-4 text-zinc-400" />
            <select
              aria-label="Khoảng thời gian"
              value={filters.days}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, days: Number(e.target.value) as DateRangeDays }))
              }
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            >
              {DATE_RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <select
            aria-label="Kênh bán"
            value={filters.channel}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, channel: e.target.value as ChannelCode }))
            }
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          >
            {CHANNEL_OPTIONS.map((ch) => (
              <option key={ch} value={ch}>
                {ch === "ALL" ? "Kênh: Tất cả" : `Kênh: ${ch}`}
              </option>
            ))}
          </select>

          <select
            aria-label="Chi nhánh"
            value={filters.warehouseCode}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, warehouseCode: e.target.value as BranchCode }))
            }
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          >
            {BRANCH_OPTIONS.map((br) => (
              <option key={br} value={br}>
                {br === "ALL" ? "Chi nhánh: Tất cả" : `Kho: ${br}`}
              </option>
            ))}
          </select>

          <select
            aria-label="Nguồn UTM"
            value={filters.utmSource}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, utmSource: e.target.value }))
            }
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          >
            {utmOptions.map((utm) => (
              <option key={utm} value={utm}>
                {utm === "ALL" ? "UTM: Tất cả" : `UTM: ${utm}`}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
              Xóa bộ lọc
            </button>
          )}
        </div>
      </section>

      {/* Graceful Error Banner */}
      {errors.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            Một số nguồn dữ liệu chưa phản hồi (vui lòng kiểm tra máy chủ dữ liệu)
          </div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 4 Executive KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Doanh thu thuần</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {overview ? formatCompactVnd(overview.kpis.net_revenue_vnd) : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Gộp: {overview ? formatVnd(overview.kpis.gross_revenue_vnd) : "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Tổng đơn hàng &amp; AOV</span>
            <ShoppingBag className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {overview ? numberFormatter.format(overview.kpis.order_count) : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            AOV: {overview ? formatVnd(overview.kpis.aov_vnd) : "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Biên lợi nhuận gộp</span>
            <TrendingUp className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {overview ? formatPct(overview.kpis.gross_margin_pct) : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Lợi nhuận: {overview ? formatCompactVnd(overview.kpis.gross_margin_vnd) : "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Cảnh báo gian lận chờ xử lý</span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {security ? numberFormatter.format(security.open_alerts_count) : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Nhật ký kiểm toán: {security?.audit_chain_intact ? "Toàn vẹn" : "Cần kiểm tra"}
          </p>
        </div>
      </section>

      {/* Viz 1 & Viz 2: Revenue Time-Series + Channel Cross-Filter */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Activity className="h-4 w-4 text-indigo-600" />
              Xu hướng doanh thu theo ngày
            </h2>
            <span className="text-xs text-zinc-500">Di chuột để xem chi tiết</span>
          </div>
          <RevenueTimeSeriesChart data={overview?.daily_series ?? []} />
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BarChart3 className="h-4 w-4 text-indigo-600" />
              Doanh thu theo kênh
            </h2>
            <span className="text-xs text-zinc-500">Bấm để lọc chéo</span>
          </div>
          <div className="space-y-3">
            {(overview?.channel_breakdown ?? []).map((item) => {
              const pct = Math.max((item.gross_revenue_vnd / maxChannelRev) * 100, 4);
              const isSelected = filters.channel === item.channel;
              return (
                <button
                  key={item.channel}
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      channel:
                        prev.channel === item.channel
                          ? "ALL"
                          : (item.channel as ChannelCode),
                    }))
                  }
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30"
                      : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800"
                  }`}
                >
                  <div className="flex items-center justify-between text-sm font-medium">
                    <span>{item.channel}</span>
                    <span>{formatCompactVnd(item.gross_revenue_vnd)}</span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${getChannelBarColor(item.channel)}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-500">
                    {numberFormatter.format(item.order_count)} đơn · Phí sàn:{" "}
                    {formatCompactVnd(item.fee_vnd)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Viz 3: Branch Margin & Inventory Health + SKU 28d Forecast Drill-Down */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Building2 className="h-4 w-4 text-emerald-600" />
              Hiệu quả &amp; Tồn kho Chi nhánh
            </h2>
            {filters.warehouseCode !== "ALL" ? (
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, warehouseCode: "ALL" }))}
                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                Đang lọc: {filters.warehouseCode} · Xem tất cả
                <X className="h-3 w-3" />
              </button>
            ) : (
              <span className="text-xs text-zinc-500">Bấm vào chi nhánh để lọc chi tiết</span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                <tr>
                  <th className="py-2">Chi nhánh</th>
                  <th className="py-2 text-right">Doanh thu thuần</th>
                  <th className="py-2 text-right">Biên gộp</th>
                  <th className="py-2 text-right">Hết hàng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(overview?.branch_breakdown ?? []).map((b) => {
                  const inv = inventoryByCode.get(b.warehouse_code);
                  const active = filters.warehouseCode === b.warehouse_code;
                  const stockout = inv?.stockout_skus ?? 0;
                  const stockoutBadgeClass =
                    !inv
                      ? "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                      : stockout === 0
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                        : stockout < 10
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                          : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300";
                  return (
                    <tr
                      key={b.warehouse_id}
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          warehouseCode:
                            prev.warehouseCode === b.warehouse_code
                              ? "ALL"
                              : (b.warehouse_code as BranchCode),
                        }))
                      }
                      className={`cursor-pointer transition ${
                        active
                          ? "bg-indigo-50/70 dark:bg-indigo-950/30"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                      }`}
                    >
                      <td className="py-3 font-medium">
                        <div className="flex items-center gap-1.5">
                          <ChevronRight
                            className={`h-3.5 w-3.5 transition-transform ${
                              active ? "rotate-90 text-indigo-600" : "text-zinc-400"
                            }`}
                          />
                          <span>{b.warehouse_code}</span>
                        </div>
                        <p className="pl-5 text-xs text-zinc-500">
                          {formatWarehouseName(b.warehouse_code, b.warehouse_name)}
                        </p>
                      </td>
                      <td className="py-3 text-right font-medium">
                        {formatCompactVnd(b.net_revenue_vnd)}
                      </td>
                      <td className="py-3 text-right text-emerald-600 dark:text-emerald-400">
                        {formatPct(b.margin_pct)}
                      </td>
                      <td className="py-3 text-right">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${stockoutBadgeClass}`}
                        >
                          {inv ? `${inv.stockout_skus}/${inv.total_skus}` : "—"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              Dự báo nhu cầu 28 ngày theo sản phẩm
            </h2>
            <span className="text-xs text-zinc-500">
              {filters.warehouseCode === "ALL" ? "Toàn hệ thống" : filters.warehouseCode} · Bấm dòng để xem chi tiết
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                <tr>
                  <th className="py-2">SKU / Sản phẩm</th>
                  <th className="py-2 text-right">Bán 7 ngày</th>
                  <th className="py-2 text-right">Thấp</th>
                  <th className="py-2 text-right">Dự kiến</th>
                  <th className="py-2 text-right">Cao</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(forecast?.top_sku_forecasts ?? []).slice(0, 8).map((sku) => (
                  <tr
                    key={`${sku.variant_id}-${sku.warehouse_code}`}
                    onClick={() => {
                      if (sku.product_id) setSelectedForecastProductId(sku.product_id);
                    }}
                    className={
                      sku.product_id
                        ? "cursor-pointer transition hover:bg-indigo-50/50 dark:hover:bg-indigo-950/20"
                        : ""
                    }
                  >
                    <td className="py-2.5">
                      <p className="font-semibold">{sku.sku}</p>
                      <p className="text-zinc-500">
                        {sku.product_name} · {sku.warehouse_code}
                      </p>
                    </td>
                    <td className="py-2.5 text-right">{sku.units_sold_7d}</td>
                    <td className="py-2.5 text-right text-zinc-500">{sku.forecast_28d_q10}</td>
                    <td className="py-2.5 text-right font-semibold text-indigo-600 dark:text-indigo-400">
                      {sku.forecast_28d_q50}
                    </td>
                    <td className="py-2.5 text-right text-zinc-500">{sku.forecast_28d_q90}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Viz 4 & Viz 5: Conversion Funnel + Operational Security Center */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Link2 className="h-4 w-4 text-indigo-600" />
              Phễu chuyển đổi 5 bước &amp; Affiliate
            </h2>
            <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
              Tỷ lệ chuyển đổi tổng:{" "}
              {funnel ? formatPct(funnel.conversion_rates.overall_conversion_pct) : "—"}
            </span>
          </div>

          <div className="space-y-3">
            {funnelSteps.map((step, idx) => {
              const topCount = Math.max(funnelSteps[0]?.count ?? 0, 1);
              const barPct =
                step.count <= 0 ? 0 : Math.max((step.count / topCount) * 100, 3);
              return (
                <div key={step.key}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {idx + 1}. {step.label}
                    </span>
                    <span className="text-zinc-500">
                      {numberFormatter.format(step.count)} ({formatPct(step.ratePct)})
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-500"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-500 uppercase">
              Đối tác Affiliate đang hoạt động
            </h3>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(funnel?.affiliate_partners ?? []).map((partner) => (
                <div
                  key={partner.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <p className="font-semibold">{formatPartnerName(partner.display_name)}</p>
                  <p className="mt-0.5 text-zinc-500">
                    {partner.code} · Hoa hồng {(partner.commission_rate_bps / 100).toFixed(1)}%
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <ShieldCheck className="h-4 w-4 text-rose-600" />
              An toàn vận hành &amp; Kiểm soát gian lận
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                security?.audit_chain_intact
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                  : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Nhật ký toàn vẹn ({security?.audit_events_count ?? 0})
            </span>
          </div>

          {/* Operational Rates + API Server Memory Bar */}
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950">
              <p className="text-zinc-500">Tỷ lệ hủy đơn</p>
              <p className="mt-1 text-sm font-bold">
                {security ? formatPct(security.order_cancel_rate_pct) : "—"}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950">
              <p className="text-zinc-500">Tỷ lệ hoàn/trả</p>
              <p className="mt-1 text-sm font-bold">
                {security ? formatPct(security.order_return_rate_pct) : "—"}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950">
              <p className="text-zinc-500">Lỗi thanh toán</p>
              <p className="mt-1 text-sm font-bold">
                {security ? formatPct(security.payment_failure_rate_pct) : "—"}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-zinc-200 p-3 text-xs dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium">
                <Cpu className="h-3.5 w-3.5 text-indigo-600" />
                Bộ nhớ máy chủ API
              </span>
              <span className={isRssHealthy ? "text-emerald-600" : "text-rose-600"}>
                {rssCurrent > 0 ? `${rssCurrent.toFixed(1)} MB / ${rssLimit} MB` : "Đang đo..."}
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className={`h-full rounded-full transition-all ${
                  isRssHealthy ? "bg-emerald-500" : "bg-rose-500"
                }`}
                style={{ width: `${rssPct}%` }}
              />
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {(security?.alerts ?? []).slice(0, 4).map((alert) => {
              const sevUpper = alert.severity.toUpperCase();
              const isHigh = sevUpper === "HIGH" || sevUpper === "CRITICAL";
              const features = extractTopFeatures(alert.explanation_json);
              return (
                <div
                  key={alert.id}
                  className="rounded-xl border border-zinc-200 p-3 text-xs dark:border-zinc-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {ANOMALY_TYPE_LABELS[alert.anomaly_type] ?? alert.anomaly_type}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isHigh
                          ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                      }`}
                    >
                      {SEVERITY_LABELS[sevUpper] ?? sevUpper} · {(alert.score * 100).toFixed(0)}%
                    </span>
                  </div>
                  <p className="mt-1 text-zinc-600 dark:text-zinc-400">
                    {extractReasonVi(alert.explanation_json)}
                  </p>
                  {features.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {features.map((feat) => (
                        <span
                          key={feat}
                          className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        >
                          {FEATURE_LABELS[feat] ?? feat}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <AiOpsPanels
        alerts={security?.alerts ?? []}
        forecastProducts={forecastProductOptions}
        selectedProductId={selectedForecastProductId}
        onAlertUpdated={() => setRefreshTick((n) => n + 1)}
      />
    </div>
  );
}
