"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Cpu,
  Filter,
  Link2,
  MapPin,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { AiOpsPanels, type SecurityAlertSummary } from "./AiOpsPanels";

type ProductForecastResponse = components["schemas"]["ProductForecastResponse"];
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
  orders_count?: number;
  revenue_vnd?: number;
  commission_vnd?: number;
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
  address?: string | null;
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
  available_qty?: number;
  days_of_cover?: number | null;
  suggested_reorder_qty?: number;
  stock_status?: string;
}

interface ForecastResponse {
  warehouse_code: string | null;
  limit: number;
  warehouse_health: WarehouseHealthItem[];
  top_sku_forecasts: SkuForecastItem[];
}

interface SecurityHealthResponse {
  open_alerts_count: number;
  severity_counts: Record<string, number>;
  alerts: SecurityAlertSummary[];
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

// Anchor date matches the latest completed order date in the dataset (UTC+7 safe)
const DATA_ANCHOR_DATE = "2026-12-12";

function computeDateWindow(days: DateRangeDays): {
  startDate: string | null;
  endDate: string | null;
} {
  if (days >= 540) {
    return { startDate: null, endDate: null };
  }
  const [y, m, d] = DATA_ANCHOR_DATE.split("-").map(Number);
  const endUtc = Date.UTC(y, m - 1, d);
  const startUtc = endUtc - (days - 1) * 86_400_000;
  const startDate = new Date(startUtc).toISOString().slice(0, 10);
  return {
    startDate,
    endDate: DATA_ANCHOR_DATE,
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

const STOCK_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  URGENT: {
    label: "Cần nhập gấp",
    className: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  },
  WATCH: {
    label: "Cần nhập",
    className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  },
  HEALTHY: {
    label: "Đủ hàng",
    className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  },
  OVERSTOCK: {
    label: "Tồn cao",
    className: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  },
};

const FORECAST_SOURCE_LABELS: Record<string, string> = {
  m2_batch_insight: "Dự báo định kỳ",
  velocity_7d_fallback: "Ước tính nhanh theo sức bán 7 ngày",
  velocity_fallback: "Ước tính nhanh theo sức bán 7 ngày",
};

function formatWarehouseName(code: string, fallback: string): string {
  return WAREHOUSE_DISPLAY_NAMES[code] ?? fallback;
}

function formatPartnerName(name: string): string {
  return name.replace(/\bThu Duc\b/g, "Thủ Đức");
}

function RevenueTimeSeriesChart({
  data,
  quickFixLabel,
  onQuickFix,
}: {
  data: DailyRevenuePoint[];
  quickFixLabel?: string | null;
  onQuickFix?: () => void;
}) {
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
      coords,
    };
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="flex h-[240px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 px-6 text-center dark:border-zinc-700">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Không có đơn hàng phát sinh cho tổ hợp bộ lọc này.
        </p>
        <p className="max-w-md text-xs text-zinc-500">
          Đơn sàn Shopee / TikTok chỉ xuất từ Kho Tổng (HUB-HCM); đơn tại quầy POS chỉ phát sinh tại
          3 chi nhánh cửa hàng (HCM-Q1, HCM-TD, HN-CG).
        </p>
        {quickFixLabel && onQuickFix && (
          <button
            type="button"
            onClick={onQuickFix}
            className="mt-1 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
          >
            {quickFixLabel}
          </button>
        )}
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
                className="outline-none focus:outline-none"
                onMouseEnter={() => setHoveredIdx(idx)}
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
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // SKU Slide-over Drawer state
  const [drawerSku, setDrawerSku] = useState<SkuForecastItem | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerForecast, setDrawerForecast] = useState<ProductForecastResponse | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [funnel, setFunnel] = useState<FunnelResponse | null>(null);
  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [allWarehouseHealth, setAllWarehouseHealth] = useState<WarehouseHealthItem[]>([]);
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
      fetchBffJson<SecurityHealthResponse>(
        "/api/backend/api/v1/analytics/security-health?limit=10",
        signal,
      ),
    ]);
    if (signal.aborted) return;

    const nextErrors: string[] = [];
    const [ov, fn, fc, sec] = results;

    if (ov.status === "fulfilled") {
      setOverview(ov.value);
    } else {
      nextErrors.push(`Tổng quan: ${ov.reason instanceof Error ? ov.reason.message : "Lỗi kết nối"}`);
    }

    if (fn.status === "fulfilled") setFunnel(fn.value);
    else nextErrors.push(`Phễu chuyển đổi: ${fn.reason instanceof Error ? fn.reason.message : "Lỗi kết nối"}`);

    if (fc.status === "fulfilled") {
      setForecast(fc.value);
      if (active.warehouseCode === "ALL") {
        setAllWarehouseHealth(fc.value.warehouse_health);
      }
    } else {
      nextErrors.push(`Dự báo tồn kho: ${fc.reason instanceof Error ? fc.reason.message : "Lỗi kết nối"}`);
    }

    if (sec.status === "fulfilled") setSecurity(sec.value);
    else nextErrors.push(`An toàn vận hành: ${sec.reason instanceof Error ? sec.reason.message : "Lỗi kết nối"}`);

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

  // Close SKU slide-over drawer with Escape key
  useEffect(() => {
    if (!drawerSku) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerSku(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerSku]);

  const openSkuDrawer = useCallback(async (skuItem: SkuForecastItem) => {
    setDrawerSku(skuItem);
    setDrawerForecast(null);
    setDrawerError(null);
    if (!skuItem.product_id) {
      setDrawerLoading(false);
      return;
    }
    setDrawerLoading(true);
    try {
      const { data, error, response } = await browserApi.GET("/api/v1/ai/forecast/{product_id}", {
        params: { path: { product_id: skuItem.product_id } },
      });
      if (error || !data) {
        const msg =
          typeof error === "object" && error && "message" in error
            ? String((error as { message?: string }).message)
            : `Chưa có dữ liệu dự báo chi tiết (mã ${response.status})`;
        setDrawerError(msg);
      } else {
        setDrawerForecast(data);
      }
    } catch {
      setDrawerError("Không thể kết nối tới dịch vụ dự báo sản phẩm.");
    } finally {
      setDrawerLoading(false);
    }
  }, []);

  const handleCopyAffiliateCode = useCallback((code: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(code);
    }
    setCopiedCode(code);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 1800);
  }, []);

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

  // Cross-filtered channels (filtered by active warehouse, all 4 channels always visible)
  const displayChannels = useMemo(
    () => overview?.channel_breakdown ?? [],
    [overview],
  );

  const channelOrdersByCode = useMemo(() => {
    const map = new Map<string, number>();
    displayChannels.forEach((c) => map.set(c.channel, c.order_count));
    return map;
  }, [displayChannels]);

  const maxChannelRev = useMemo(() => {
    if (displayChannels.length === 0) return 1;
    return Math.max(...displayChannels.map((c) => c.gross_revenue_vnd), 1);
  }, [displayChannels]);

  // Cross-filtered branches (filtered by active channel, all 4 branches always visible)
  const displayBranches = useMemo(
    () => overview?.branch_breakdown ?? [],
    [overview],
  );

  const branchRevByCode = useMemo(() => {
    const map = new Map<string, number>();
    displayBranches.forEach((b) => map.set(b.warehouse_code, b.net_revenue_vnd));
    return map;
  }, [displayBranches]);

  const inventoryByCode = useMemo(() => {
    const map = new Map<string, WarehouseHealthItem>();
    allWarehouseHealth.forEach((w) => map.set(w.warehouse_code, w));
    forecast?.warehouse_health.forEach((w) => map.set(w.warehouse_code, w));
    return map;
  }, [allWarehouseHealth, forecast]);

  // 4 true non-duplicate conversion stages
  const funnelSteps = useMemo(() => {
    if (!funnel) return [];
    const t = funnel.totals;
    const r = funnel.conversion_rates;
    return [
      {
        key: "product_views",
        label: "Xem sản phẩm",
        count: t.product_views,
        ratePct: t.product_views > 0 ? 100 : 0,
      },
      {
        key: "add_to_carts",
        label: "Thêm vào giỏ",
        count: t.add_to_carts,
        ratePct: r.product_to_cart_pct,
      },
      {
        key: "begin_checkouts",
        label: "Bắt đầu thanh toán",
        count: t.begin_checkouts,
        ratePct: r.cart_to_checkout_pct,
      },
      {
        key: "purchases",
        label: "Hoàn tất đơn hàng",
        count: t.purchases,
        ratePct: r.checkout_to_purchase_pct,
      },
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
  const isSystemHealthy = isRssHealthy && (security?.audit_chain_intact ?? true);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header with compact System Health Status Popover */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-indigo-600 uppercase dark:text-indigo-400">
            KOMA STUDIO · Hệ thống Phân tích &amp; Vận hành
          </p>
          <h1 className="text-2xl font-bold tracking-tight">
            Bảng điều khiển Phân tích Đa kênh
          </h1>
        </div>

        <div className="relative flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setStatusPopoverOpen((open) => !open)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-xs transition ${
              isSystemHealthy
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isSystemHealthy ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {isSystemHealthy ? "Hệ thống ổn định" : "Cần kiểm tra hệ thống"}
          </button>

          {statusPopoverOpen && (
            <div className="absolute top-12 right-0 z-30 w-80 rounded-2xl border border-zinc-200 bg-white p-4 text-xs shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5 dark:border-zinc-800">
                <span className="font-semibold">Tình trạng hạ tầng &amp; Bảo mật</span>
                <button
                  type="button"
                  onClick={() => setStatusPopoverOpen(false)}
                  aria-label="Đóng bảng tình trạng hệ thống"
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 space-y-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                      <Cpu className="h-3.5 w-3.5 text-indigo-600" />
                      Bộ nhớ máy chủ API
                    </span>
                    <span className={isRssHealthy ? "font-semibold text-emerald-600" : "font-semibold text-rose-600"}>
                      {rssCurrent > 0 ? `${rssCurrent.toFixed(1)} MB / ${rssLimit} MB` : "Đang đo..."}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${isRssHealthy ? "bg-emerald-500" : "bg-rose-500"}`}
                      style={{ width: `${rssPct}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2 dark:bg-zinc-950">
                  <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Nhật ký kiểm toán
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {security?.audit_chain_intact ? "Toàn vẹn" : "Cần kiểm tra"} (
                    {numberFormatter.format(security?.audit_events_count ?? 0)})
                  </span>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setRefreshTick((n) => n + 1)}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium shadow-xs transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới dữ liệu
          </button>
        </div>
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
            onChange={(e) => {
              const nextChannel = e.target.value as ChannelCode;
              setFilters((prev) => {
                const incompatibleHub =
                  nextChannel === "POS" && prev.warehouseCode === "HUB-HCM";
                const incompatibleStore =
                  (nextChannel === "SHOPEE" || nextChannel === "TIKTOK") &&
                  prev.warehouseCode !== "ALL" &&
                  prev.warehouseCode !== "HUB-HCM";
                return {
                  ...prev,
                  channel: nextChannel,
                  warehouseCode:
                    incompatibleHub || incompatibleStore ? "ALL" : prev.warehouseCode,
                };
              });
            }}
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          >
            {CHANNEL_OPTIONS.map((ch) => {
              const noOrders =
                ch !== "ALL" &&
                filters.warehouseCode !== "ALL" &&
                channelOrdersByCode.has(ch) &&
                (channelOrdersByCode.get(ch) ?? 0) === 0;
              return (
                <option
                  key={ch}
                  value={ch}
                  disabled={!loading && noOrders && ch !== filters.channel}
                >
                  {ch === "ALL" ? "Kênh: Tất cả" : `Kênh: ${ch}`}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Chi nhánh"
            value={filters.warehouseCode}
            onChange={(e) => {
              const nextWarehouse = e.target.value as BranchCode;
              setFilters((prev) => {
                const incompatibleHub =
                  nextWarehouse === "HUB-HCM" && prev.channel === "POS";
                const incompatibleStore =
                  nextWarehouse !== "ALL" &&
                  nextWarehouse !== "HUB-HCM" &&
                  (prev.channel === "SHOPEE" || prev.channel === "TIKTOK");
                return {
                  ...prev,
                  warehouseCode: nextWarehouse,
                  channel:
                    incompatibleHub || incompatibleStore ? "ALL" : prev.channel,
                };
              });
            }}
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          >
            {BRANCH_OPTIONS.map((br) => {
              const noRev =
                br !== "ALL" &&
                filters.channel !== "ALL" &&
                branchRevByCode.has(br) &&
                (branchRevByCode.get(br) ?? 0) === 0;
              return (
                <option
                  key={br}
                  value={br}
                  disabled={!loading && noRev && br !== filters.warehouseCode}
                >
                  {br === "ALL" ? "Chi nhánh: Tất cả" : `Kho: ${br}`}
                </option>
              );
            })}
          </select>

          {utmOptions.length > 2 && (
            <select
              aria-label="Nguồn UTM"
              value={filters.utmSource}
              onChange={(e) => setFilters((prev) => ({ ...prev, utmSource: e.target.value }))}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            >
              {utmOptions.map((utm) => (
                <option key={utm} value={utm}>
                  {utm === "ALL" ? "UTM: Tất cả" : `UTM: ${utm}`}
                </option>
              ))}
            </select>
          )}

          {loading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Đang cập nhật...
            </span>
          )}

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
      <section
        className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-4 ${
          loading ? "opacity-65" : "opacity-100"
        }`}
      >
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Doanh thu thuần</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {overview ? formatCompactVnd(overview.kpis.net_revenue_vnd) : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Doanh thu gộp: {overview ? formatVnd(overview.kpis.gross_revenue_vnd) : "—"}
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
            Giá trị TB/đơn: {overview ? formatVnd(overview.kpis.aov_vnd) : "—"}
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
            Lợi nhuận gộp: {overview ? formatCompactVnd(overview.kpis.gross_margin_vnd) : "—"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            document.getElementById("ai-ops-center")?.scrollIntoView({ behavior: "smooth" });
          }}
          className="rounded-2xl border border-zinc-200 bg-white p-5 text-left shadow-xs transition hover:border-rose-300 hover:bg-rose-50/30 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-rose-900"
        >
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Cảnh báo gian lận (Toàn hệ thống)</span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {security ? numberFormatter.format(security.open_alerts_count) : "—"}
          </p>
          <p className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">
            Bấm để mở trung tâm kiểm duyệt →
          </p>
        </button>
      </section>

      {/* Viz 1 & Viz 2: Revenue Time-Series + Cross-Highlight Channel Mix */}
      <section
        className={`grid grid-cols-1 gap-6 transition-opacity xl:grid-cols-12 ${
          loading ? "opacity-65" : "opacity-100"
        }`}
      >
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Activity className="h-4 w-4 text-indigo-600" />
              Xu hướng doanh thu theo ngày
            </h2>
            <span className="text-xs text-zinc-500">
              {filters.channel !== "ALL" || filters.warehouseCode !== "ALL"
                ? `Đang lọc: ${filters.channel !== "ALL" ? filters.channel : "Tất cả kênh"} · ${filters.warehouseCode !== "ALL" ? filters.warehouseCode : "Tất cả kho"}`
                : "Di chuột để xem chi tiết"}
            </span>
          </div>
          <RevenueTimeSeriesChart
            data={overview?.daily_series ?? []}
            quickFixLabel={
              filters.channel === "SHOPEE" || filters.channel === "TIKTOK"
                ? "Chuyển sang Kho Tổng (HUB-HCM)"
                : filters.channel === "POS" && filters.warehouseCode === "HUB-HCM"
                  ? "Xem tất cả chi nhánh cửa hàng"
                  : hasActiveFilters
                    ? "Đặt lại bộ lọc"
                    : null
            }
            onQuickFix={() => {
              if (filters.channel === "SHOPEE" || filters.channel === "TIKTOK") {
                setFilters((prev) => ({ ...prev, warehouseCode: "HUB-HCM" }));
              } else if (filters.channel === "POS" && filters.warehouseCode === "HUB-HCM") {
                setFilters((prev) => ({ ...prev, warehouseCode: "ALL" }));
              } else {
                setFilters(DEFAULT_FILTERS);
              }
            }}
          />
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BarChart3 className="h-4 w-4 text-indigo-600" />
              Doanh thu theo kênh
            </h2>
            <span className="text-xs text-zinc-500">
              {filters.warehouseCode !== "ALL"
                ? `Tại ${filters.warehouseCode}`
                : "Bấm để lọc chéo"}
            </span>
          </div>
          <div className="space-y-3">
            {displayChannels.map((item) => {
              const hasOrders = item.order_count > 0;
              const pct = hasOrders ? Math.max((item.gross_revenue_vnd / maxChannelRev) * 100, 4) : 0;
              const isSelected = filters.channel === item.channel;
              const isUnavailable = !hasOrders && !isSelected;
              const isDimmed = filters.channel !== "ALL" && !isSelected && hasOrders;
              return (
                <button
                  key={item.channel}
                  type="button"
                  disabled={isUnavailable}
                  onClick={() => {
                    if (isUnavailable) return;
                    setFilters((prev) => ({
                      ...prev,
                      channel:
                        prev.channel === item.channel ? "ALL" : (item.channel as ChannelCode),
                    }));
                  }}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/30 dark:bg-indigo-950/30"
                      : isUnavailable
                        ? "cursor-not-allowed border-zinc-200/80 bg-zinc-50/70 opacity-45 dark:border-zinc-800/70 dark:bg-zinc-950/60"
                        : "cursor-pointer border-zinc-200 hover:border-zinc-300 dark:border-zinc-800"
                  } ${isDimmed ? "opacity-55 hover:opacity-85" : ""}`}
                >
                  <div className="flex items-center justify-between text-sm font-medium">
                    <span className="flex items-center gap-1.5">
                      {item.channel}
                      {isSelected && (
                        <span className="rounded-full bg-indigo-100 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                          Đang lọc
                        </span>
                      )}
                    </span>
                    <span className={hasOrders ? "" : "text-zinc-400"}>
                      {formatCompactVnd(item.gross_revenue_vnd)}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    {pct > 0 && (
                      <div
                        className={`h-full rounded-full ${getChannelBarColor(item.channel)}`}
                        style={{ width: `${pct}%` }}
                      />
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-500">
                    {hasOrders ? (
                      <>
                        {numberFormatter.format(item.order_count)} đơn · Phí sàn:{" "}
                        {formatCompactVnd(item.fee_vnd)}
                      </>
                    ) : (
                      `Không phát sinh tại ${filters.warehouseCode !== "ALL" ? filters.warehouseCode : "kỳ này"}`
                    )}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Viz 3: Expandable Branch Margin & Inventory Health + Replenishment Planner */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-5 dark:border-zinc-800 dark:bg-zinc-900">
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
              <span className="text-xs text-zinc-500">
                {filters.channel !== "ALL"
                  ? `Kênh ${filters.channel} · Bấm chi nhánh để lọc`
                  : "Bấm chi nhánh để xem tồn kho & lọc"}
              </span>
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
                {displayBranches.map((b) => {
                  const inv = inventoryByCode.get(b.warehouse_code);
                  const active = filters.warehouseCode === b.warehouse_code;
                  const hasRev = b.net_revenue_vnd > 0;
                  const unavailable = !hasRev && !active;
                  const dimmed = filters.warehouseCode !== "ALL" && !active && hasRev;
                  const stockout = inv?.stockout_skus ?? 0;
                  const stockoutBadgeClass = !inv
                    ? "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                    : stockout === 0
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                      : stockout < 10
                        ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                        : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300";
                  return (
                    <Fragment key={b.warehouse_id}>
                      <tr
                        aria-disabled={unavailable}
                        onClick={() => {
                          if (unavailable) return;
                          setFilters((prev) => ({
                            ...prev,
                            warehouseCode:
                              prev.warehouseCode === b.warehouse_code
                                ? "ALL"
                                : (b.warehouse_code as BranchCode),
                          }));
                        }}
                        className={`transition ${
                          active
                            ? "cursor-pointer bg-indigo-50/70 dark:bg-indigo-950/30"
                            : unavailable
                              ? "cursor-not-allowed bg-zinc-50/60 opacity-45 dark:bg-zinc-950/50"
                              : "cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                        } ${dimmed ? "opacity-55 hover:opacity-90" : ""}`}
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
                        <td className={`py-3 text-right font-medium ${hasRev ? "" : "text-zinc-400"}`}>
                          {formatCompactVnd(b.net_revenue_vnd)}
                        </td>
                        <td className="py-3 text-right text-emerald-600 dark:text-emerald-400">
                          {hasRev ? formatPct(b.margin_pct) : <span className="text-zinc-400">—</span>}
                        </td>
                        <td className="py-3 text-right">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${stockoutBadgeClass}`}
                          >
                            {inv ? `${inv.stockout_skus}/${inv.total_skus}` : "—"}
                          </span>
                        </td>
                      </tr>
                      {active && inv && (
                        <tr className="bg-indigo-50/40 dark:bg-indigo-950/20">
                          <td colSpan={4} className="px-4 py-3 text-xs">
                            <div className="grid grid-cols-3 gap-2">
                              <div className="rounded-lg bg-white/90 p-2 dark:bg-zinc-900">
                                <p className="text-[10px] text-zinc-500">Giá trị tồn kho</p>
                                <p className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                                  {formatCompactVnd(inv.inventory_value_vnd)}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/90 p-2 dark:bg-zinc-900">
                                <p className="text-[10px] text-zinc-500">Mã sắp hết hàng</p>
                                <p className="mt-0.5 font-semibold text-amber-700 dark:text-amber-400">
                                  {numberFormatter.format(inv.low_stock_skus)} SKU
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/90 p-2 dark:bg-zinc-900">
                                <p className="text-[10px] text-zinc-500">Tổng mã đang lưu</p>
                                <p className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                                  {numberFormatter.format(inv.total_skus)} SKU
                                </p>
                              </div>
                            </div>
                            {inv.address && (
                              <p className="mt-2 flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                                <MapPin className="h-3 w-3 shrink-0 text-indigo-500" />
                                {inv.address}
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Replenishment Planner Table */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Package className="h-4 w-4 text-indigo-600" />
              Kế hoạch nhập hàng &amp; Dự báo 28 ngày
            </h2>
            <span className="text-xs text-zinc-500">
              {filters.warehouseCode === "ALL" ? "Toàn hệ thống" : filters.warehouseCode} · Bấm dòng
              để mở bảng chi tiết
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                <tr>
                  <th className="py-2">SKU / Sản phẩm</th>
                  <th className="py-2 text-right">Tồn kho</th>
                  <th className="py-2 text-right">Dự báo 28 ngày</th>
                  <th className="py-2 text-right">Đủ bán</th>
                  <th className="py-2 text-right">Đề xuất nhập</th>
                  <th className="py-2 text-right">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(forecast?.top_sku_forecasts ?? []).slice(0, 8).map((sku) => {
                  const statusCfg =
                    STOCK_STATUS_CONFIG[sku.stock_status ?? "HEALTHY"] ??
                    STOCK_STATUS_CONFIG.HEALTHY;
                  const reorderQty = sku.suggested_reorder_qty ?? 0;
                  return (
                    <tr
                      key={`${sku.variant_id}-${sku.warehouse_code}`}
                      onClick={() => void openSkuDrawer(sku)}
                      className="cursor-pointer transition hover:bg-indigo-50/50 dark:hover:bg-indigo-950/20"
                    >
                      <td className="py-2.5 pr-2">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">{sku.sku}</p>
                        <p className="max-w-[230px] truncate text-zinc-500">
                          {sku.product_name} · {sku.warehouse_code}
                        </p>
                      </td>
                      <td className="py-2.5 text-right font-medium">
                        {numberFormatter.format(sku.available_qty ?? 0)}
                      </td>
                      <td className="py-2.5 text-right">
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          {sku.forecast_28d_q50}
                        </span>
                        <span className="block text-[10px] text-zinc-400">
                          {sku.forecast_28d_q10}–{sku.forecast_28d_q90}
                        </span>
                      </td>
                      <td className="py-2.5 text-right text-zinc-600 dark:text-zinc-300">
                        {sku.days_of_cover !== null && sku.days_of_cover !== undefined
                          ? `${sku.days_of_cover.toFixed(0)} ngày`
                          : "—"}
                      </td>
                      <td className="py-2.5 text-right font-semibold">
                        {reorderQty > 0 ? (
                          <span className="text-rose-600 dark:text-rose-400">+{reorderQty} sp</span>
                        ) : (
                          <span className="text-zinc-400">Đủ</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusCfg.className}`}
                        >
                          {statusCfg.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Viz 4: 4-Step Non-Duplicate Funnel + Interactive Affiliate Performance Table */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Link2 className="h-4 w-4 text-indigo-600" />
                Phễu chuyển đổi 4 bước
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Toàn hệ thống theo kỳ lọc (gồm cả đơn chờ/hủy)
              </p>
            </div>
            <span className="shrink-0 text-xs font-medium text-indigo-600 dark:text-indigo-400">
              Chuyển đổi tổng:{" "}
              {funnel ? formatPct(funnel.conversion_rates.overall_conversion_pct) : "—"}
            </span>
          </div>

          <div className="space-y-3.5">
            {funnelSteps.map((step, idx) => {
              const topCount = Math.max(funnelSteps[0]?.count ?? 0, 1);
              const barPct = step.count <= 0 ? 0 : Math.max((step.count / topCount) * 100, 3);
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
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-500"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs xl:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Hiệu quả Đối tác Affiliate</h2>
              <p className="text-xs text-zinc-500">
                Theo dõi mã giới thiệu, tỷ lệ hoa hồng và đơn hàng ghi nhận qua liên kết đối tác
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              {(funnel?.affiliate_partners ?? []).length} đối tác đang hoạt động
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                <tr>
                  <th className="py-2">Đối tác &amp; Mã giới thiệu</th>
                  <th className="py-2 text-right">Hoa hồng</th>
                  <th className="py-2 text-right">Đơn ghi nhận</th>
                  <th className="py-2 text-right">Doanh thu</th>
                  <th className="py-2 text-right">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(funnel?.affiliate_partners ?? []).map((partner) => {
                  const isCopied = copiedCode === partner.code;
                  const ordersCount = partner.orders_count ?? 0;
                  const revenueVnd = partner.revenue_vnd ?? 0;
                  const commissionVnd = partner.commission_vnd ?? 0;
                  return (
                    <tr key={partner.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="py-3">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatPartnerName(partner.display_name)}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            {partner.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyAffiliateCode(partner.code)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3" />
                                Đã chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Sao chép mã
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <span className="font-semibold">
                          {(partner.commission_rate_bps / 100).toFixed(1)}%
                        </span>
                        {commissionVnd > 0 && (
                          <span className="block text-[10px] text-zinc-500">
                            {formatCompactVnd(commissionVnd)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right font-medium text-zinc-800 dark:text-zinc-200">
                        {numberFormatter.format(ordersCount)} đơn
                      </td>
                      <td className="py-3 text-right font-semibold text-indigo-600 dark:text-indigo-400">
                        {formatCompactVnd(revenueVnd)}
                      </td>
                      <td className="py-3 text-right">
                        {ordersCount > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                            Đang sinh doanh thu
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                            <CheckCircle2 className="h-3 w-3 text-zinc-400" />
                            Chưa phát sinh đơn
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Unified AI Operations Center (Fraud + VoC/QC + Quick Forecast) */}
      <AiOpsPanels
        alerts={security?.alerts ?? []}
        operationalRates={
          security
            ? {
                cancelRatePct: security.order_cancel_rate_pct,
                returnRatePct: security.order_return_rate_pct,
                paymentFailureRatePct: security.payment_failure_rate_pct,
              }
            : null
        }
        forecastProducts={forecastProductOptions}
        refreshTick={refreshTick}
        onAlertUpdated={() => setRefreshTick((n) => n + 1)}
      />

      {/* Right-Side Slide-Over Drawer for SKU Replenishment Detail */}
      {drawerSku && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setDrawerSku(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết dự báo & đề xuất nhập hàng"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
              <div>
                <p className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  {drawerSku.sku} · {drawerSku.warehouse_code}
                </p>
                <h3 className="mt-1 text-base font-bold">{drawerSku.product_name}</h3>
                {(drawerSku.size || drawerSku.color) && (
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {[drawerSku.color, drawerSku.size].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrawerSku(null)}
                aria-label="Đóng bảng chi tiết"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-xs">
              {/* Instant KPIs from Replenishment Row */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-zinc-500">Tồn kho hiện tại ({drawerSku.warehouse_code})</p>
                  <p className="mt-1 text-xl font-bold">
                    {numberFormatter.format(drawerSku.available_qty ?? 0)} sp
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Đủ bán:{" "}
                    {drawerSku.days_of_cover !== null && drawerSku.days_of_cover !== undefined
                      ? `${drawerSku.days_of_cover.toFixed(1)} ngày`
                      : "Chưa đủ dữ liệu"}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-zinc-500">Đề xuất nhập bổ sung</p>
                  <p className="mt-1 text-xl font-bold text-indigo-600 dark:text-indigo-400">
                    +{numberFormatter.format(drawerSku.suggested_reorder_qty ?? 0)} sp
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Dự báo 28 ngày: {drawerSku.forecast_28d_q50} ({drawerSku.forecast_28d_q10}–
                    {drawerSku.forecast_28d_q90})
                  </p>
                </div>
              </div>

              {/* Live Product-Level Forecast Breakdown */}
              <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Phân tích dự báo toàn hệ thống (28 ngày)
                </h4>
                {drawerLoading ? (
                  <p className="mt-3 text-zinc-500">Đang tải dữ liệu dự báo chi tiết...</p>
                ) : drawerError ? (
                  <p className="mt-3 text-amber-700 dark:text-amber-400">{drawerError}</p>
                ) : drawerForecast ? (
                  <div className="mt-3 space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>
                        Nguồn:{" "}
                        {FORECAST_SOURCE_LABELS[drawerForecast.source] ?? drawerForecast.source}
                      </span>
                      <span>Khung {drawerForecast.horizon_days} ngày</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-900">
                        <p className="text-[11px] text-zinc-500">Dự kiến bán toàn SPU</p>
                        <p className="mt-0.5 text-base font-bold">
                          {numberFormatter.format(drawerForecast.forecast_28d_q50)} sp
                        </p>
                        <p className="text-[10px] text-zinc-500">
                          Khoảng {drawerForecast.forecast_28d_q10}–{drawerForecast.forecast_28d_q90}{" "}
                          sp
                        </p>
                      </div>
                      <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-900">
                        <p className="text-[11px] text-zinc-500">Bán 7 ngày gần nhất</p>
                        <p className="mt-0.5 text-base font-bold">
                          {numberFormatter.format(drawerForecast.units_sold_7d)} sp
                        </p>
                        <p className="text-[10px] text-zinc-500">
                          {drawerForecast.is_fallback ? "Ước tính nhanh" : "Dự báo định kỳ"}
                        </p>
                      </div>
                    </div>
                    <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 dark:border-indigo-950 dark:bg-indigo-950/30">
                      <p className="text-[11px] text-indigo-800 dark:text-indigo-300">
                        Doanh thu dự kiến 28 ngày (toàn SPU):{" "}
                        <span className="font-bold">
                          {formatVnd(drawerForecast.projected_revenue_q50_vnd)}
                        </span>
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>

              <p className="text-[11px] text-zinc-500">
                Nhấn <kbd className="rounded border px-1 py-0.5 font-mono">Esc</kbd> hoặc bấm ra
                ngoài để đóng bảng chi tiết.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
