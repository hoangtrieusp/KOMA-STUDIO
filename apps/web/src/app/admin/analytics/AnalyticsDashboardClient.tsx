"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Filter,
  Layers,
  Link2,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { AiOpsPanels } from "./AiOpsPanels";
import { MerchandisingTab } from "./MerchandisingTab";
import { type ChartGranularity, RevenueTimeSeriesChart } from "./RevenueChart";
import {
  type AnalyticsTab,
  type BranchCode,
  CHANNEL_OPTIONS,
  type ChannelCode,
  DATE_RANGE_OPTIONS,
  DEFAULT_FILTERS,
  type DateRangeDays,
  FORECAST_SOURCE_LABELS,
  type FilterState,
  type ForecastResponse,
  type FunnelResponse,
  type MerchandisingResponse,
  type OverviewResponse,
  type SecurityHealthResponse,
  type SkuForecastItem,
  type WarehouseHealthItem,
  computeDateWindow,
  formatCompactVnd,
  formatPartnerName,
  formatPct,
  formatVnd,
  numberFormatter,
} from "./types";

type ProductForecastResponse = components["schemas"]["ProductForecastResponse"];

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

function DeltaBadge({
  value,
  unit = "%",
  invertPolarity = false,
}: {
  value: number | null | undefined;
  unit?: "%" | "pp";
  invertPolarity?: boolean;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return (
      <span className="inline-flex items-center rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
        Toàn kỳ
      </span>
    );
  }
  const isZero = Math.abs(value) < 0.05;
  const isPositive = value > 0;
  const isGood = invertPolarity ? !isPositive : isPositive;
  const badgeClass = isZero
    ? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
    : isGood
      ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300"
      : "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300";

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${badgeClass}`}
    >
      {!isZero &&
        (isPositive ? (
          <ArrowUpRight className="h-3 w-3" />
        ) : (
          <ArrowDownRight className="h-3 w-3" />
        ))}
      {isPositive ? "+" : ""}
      {value.toFixed(1)}
      {unit}
    </span>
  );
}

export default function AnalyticsDashboardClient() {
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("overview");
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [chartGranularity, setChartGranularity] = useState<ChartGranularity>("D");
  const [showCompareOverlay, setShowCompareOverlay] = useState(true);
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
  const [merchandising, setMerchandising] = useState<MerchandisingResponse | null>(null);
  const [allWarehouseHealth, setAllWarehouseHealth] = useState<WarehouseHealthItem[]>([]);
  const [security, setSecurity] = useState<SecurityHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  // Sync URL query params on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab") as AnalyticsTab | null;
    if (tabParam && ["overview", "merchandising", "growth", "risk"].includes(tabParam)) {
      setActiveTab(tabParam);
    }
    const daysParam = Number(sp.get("days"));
    const channelParam = sp.get("channel") as ChannelCode | null;
    const branchParam = sp.get("branch") as BranchCode | null;
    setFilters((prev) => ({
      ...prev,
      days: [30, 90, 180, 540].includes(daysParam) ? (daysParam as DateRangeDays) : prev.days,
      channel:
        channelParam && ["ALL", "WEB", "SHOPEE", "POS", "TIKTOK"].includes(channelParam)
          ? channelParam
          : prev.channel,
      warehouseCode:
        branchParam && ["ALL", "HUB-HCM", "HCM-Q1", "HCM-TD", "HN-CG"].includes(branchParam)
          ? branchParam
          : prev.warehouseCode,
    }));
  }, []);

  // Push filter & tab state to URL cleanly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams();
    sp.set("tab", activeTab);
    sp.set("days", String(filters.days));
    if (filters.channel !== "ALL") sp.set("channel", filters.channel);
    if (filters.warehouseCode !== "ALL") sp.set("branch", filters.warehouseCode);
    window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`);
  }, [activeTab, filters.days, filters.channel, filters.warehouseCode]);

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

    const forecastQs = new URLSearchParams({ limit: "15" });
    if (active.warehouseCode !== "ALL") forecastQs.set("warehouse_code", active.warehouseCode);

    const merchQs = new URLSearchParams({ limit: "12" });
    if (active.warehouseCode !== "ALL") merchQs.set("warehouse_code", active.warehouseCode);

    const results = await Promise.allSettled([
      fetchBffJson<OverviewResponse>(`/api/backend/api/v1/analytics/overview?${overviewQs}`, signal),
      fetchBffJson<FunnelResponse>(`/api/backend/api/v1/analytics/funnel?${funnelQs}`, signal),
      fetchBffJson<ForecastResponse>(`/api/backend/api/v1/analytics/forecast?${forecastQs}`, signal),
      fetchBffJson<MerchandisingResponse>(
        `/api/backend/api/v1/analytics/merchandising?${merchQs}`,
        signal,
      ),
      fetchBffJson<SecurityHealthResponse>(
        "/api/backend/api/v1/analytics/security-health?limit=10",
        signal,
      ),
    ]);
    if (signal.aborted) return;

    const nextErrors: string[] = [];
    const [ov, fn, fc, mc, sec] = results;

    if (ov.status === "fulfilled") setOverview(ov.value);
    else nextErrors.push(`Tổng quan: ${ov.reason instanceof Error ? ov.reason.message : "Lỗi kết nối"}`);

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

    if (mc.status === "fulfilled") setMerchandising(mc.value);
    else nextErrors.push(`Tồn kho & Dải size: ${mc.reason instanceof Error ? mc.reason.message : "Lỗi kết nối"}`);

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

  const displayChannels = useMemo(() => overview?.channel_breakdown ?? [], [overview]);
  const channelOrdersByCode = useMemo(() => {
    const map = new Map<string, number>();
    displayChannels.forEach((c) => map.set(c.channel, c.order_count));
    return map;
  }, [displayChannels]);

  const displayBranches = useMemo(() => overview?.branch_breakdown ?? [], [overview]);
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

  // Online vs POS split for Tab 3
  const onlineVsPos = useMemo(() => {
    let onlineRev = 0;
    let onlineOrders = 0;
    let onlinePayout = 0;
    let posRev = 0;
    let posOrders = 0;
    for (const c of displayChannels) {
      if (c.channel === "POS") {
        posRev += c.gross_revenue_vnd;
        posOrders += c.order_count;
      } else {
        onlineRev += c.gross_revenue_vnd;
        onlineOrders += c.order_count;
        onlinePayout += c.net_payout_vnd;
      }
    }
    const total = onlineRev + posRev;
    return {
      onlineRev,
      onlineOrders,
      onlinePayout,
      onlineSharePct: total > 0 ? (onlineRev / total) * 100 : 0,
      posRev,
      posOrders,
      posSharePct: total > 0 ? (posRev / total) * 100 : 0,
    };
  }, [displayChannels]);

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

  const kpis = overview?.kpis ?? null;
  const deltas = overview?.deltas ?? null;
  const combinedCancelReturnPct = kpis ? kpis.cancel_rate_pct + kpis.return_rate_pct : 0;

  // Commercial Waterfall rows (GMV -> Discount -> Refund -> Marketplace Fee -> Tax -> Net Payout)
  const waterfallSteps = useMemo(() => {
    if (!kpis) return [];
    const base = Math.max(kpis.gross_subtotal_vnd, kpis.gross_revenue_vnd, 1);
    return [
      {
        label: "GMV gốc (giá niêm yết)",
        value: kpis.gross_subtotal_vnd,
        pct: 100,
        tone: "bg-zinc-800 dark:bg-zinc-200",
        isDeduction: false,
      },
      {
        label: "Khuyến mãi & Mã giảm giá",
        value: -kpis.discount_total_vnd,
        pct: Math.min((kpis.discount_total_vnd / base) * 100, 100),
        tone: "bg-amber-400",
        isDeduction: true,
      },
      {
        label: "Hoàn trả / Đổi hàng",
        value: -kpis.refund_total_vnd,
        pct: Math.min((kpis.refund_total_vnd / base) * 100, 100),
        tone: "bg-rose-400",
        isDeduction: true,
      },
      {
        label: "Phí sàn (Shopee / TikTok)",
        value: -kpis.marketplace_fee_vnd,
        pct: Math.min((kpis.marketplace_fee_vnd / base) * 100, 100),
        tone: "bg-orange-400",
        isDeduction: true,
      },
      {
        label: "Thuế khấu trừ (NĐ 117/2025)",
        value: -kpis.tax_withheld_vnd,
        pct: Math.min((kpis.tax_withheld_vnd / base) * 100, 100),
        tone: "bg-rose-500",
        isDeduction: true,
      },
      {
        label: "Tiền thực nhận (Net Payout)",
        value: kpis.net_payout_vnd,
        pct: Math.min((kpis.net_payout_vnd / base) * 100, 100),
        tone: "bg-emerald-600 dark:bg-emerald-500",
        isDeduction: false,
        highlight: true,
      },
    ];
  }, [kpis]);

  const urgentReplenishCount = useMemo(
    () =>
      (forecast?.top_sku_forecasts ?? []).filter(
        (s) => s.stock_status === "URGENT" || (s.suggested_reorder_qty ?? 0) > 0,
      ).length,
    [forecast],
  );
  const brokenSizeCount = merchandising?.broken_size_runs.length ?? 0;

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            KOMA STUDIO · Điều hành Thời trang Đa kênh
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Trung tâm Phân tích &amp; Vận hành
          </h1>
        </div>

        <div className="relative flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setStatusPopoverOpen((open) => !open)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium shadow-xs transition ${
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
            <div className="absolute top-11 right-0 z-40 w-80 rounded-2xl border border-zinc-200 bg-white p-4 text-xs shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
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
                    <span
                      className={
                        isRssHealthy
                          ? "font-semibold tabular-nums text-emerald-600"
                          : "font-semibold tabular-nums text-rose-600"
                      }
                    >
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
                  <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium shadow-xs transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>
        </div>
      </header>

      {/* Global Sticky Control Bar: Filter Bar + 4 Role-Based Business Tabs */}
      <div className="sticky top-0 z-20 -mx-4 space-y-3 border-b border-zinc-200/80 bg-zinc-50/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 dark:border-zinc-800 dark:bg-zinc-950/95">
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-zinc-200/80 bg-white px-3.5 py-2.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 uppercase">
            <Filter className="h-3.5 w-3.5" />
            Bộ lọc
          </div>

          <label className="flex items-center gap-1.5 text-xs">
            <Calendar className="h-3.5 w-3.5 text-zinc-400" />
            <select
              aria-label="Khoảng thời gian"
              value={filters.days}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, days: Number(e.target.value) as DateRangeDays }))
              }
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium dark:border-zinc-700 dark:bg-zinc-950"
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
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium dark:border-zinc-700 dark:bg-zinc-950"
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
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium dark:border-zinc-700 dark:bg-zinc-950"
          >
            <option value="ALL">Chi nhánh: Tất cả</option>
            <optgroup label="Kho tổng (Online / Sàn TMĐT)">
              <option
                value="HUB-HCM"
                disabled={
                  !loading &&
                  filters.channel !== "ALL" &&
                  branchRevByCode.has("HUB-HCM") &&
                  (branchRevByCode.get("HUB-HCM") ?? 0) === 0 &&
                  filters.warehouseCode !== "HUB-HCM"
                }
              >
                Kho tổng: HUB-HCM
              </option>
            </optgroup>
            <optgroup label="Cửa hàng bán lẻ (POS)">
              {(["HCM-Q1", "HCM-TD", "HN-CG"] as const).map((br) => {
                const noRev =
                  filters.channel !== "ALL" &&
                  branchRevByCode.has(br) &&
                  (branchRevByCode.get(br) ?? 0) === 0;
                return (
                  <option
                    key={br}
                    value={br}
                    disabled={!loading && noRev && br !== filters.warehouseCode}
                  >
                    Cửa hàng: {br}
                  </option>
                );
              })}
            </optgroup>
          </select>

          {utmOptions.length > 2 && (
            <select
              aria-label="Nguồn UTM"
              value={filters.utmSource}
              onChange={(e) => setFilters((prev) => ({ ...prev, utmSource: e.target.value }))}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium dark:border-zinc-700 dark:bg-zinc-950"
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
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
              Xóa bộ lọc
            </button>
          )}
        </div>

        {/* 4 Role-Based Business Navigation Tabs */}
        <nav
          aria-label="Phân khu phân tích"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              {
                id: "overview",
                label: "Tổng quan Kinh doanh",
                icon: BarChart3,
                badge: null,
              },
              {
                id: "merchandising",
                label: "Sản phẩm, Dải Size & Tồn kho",
                icon: Layers,
                badge: brokenSizeCount > 0 ? brokenSizeCount : null,
              },
              {
                id: "growth",
                label: "Tăng trưởng, Kênh & Khách hàng",
                icon: Users,
                badge: null,
              },
              {
                id: "risk",
                label: "Rủi ro, Tài chính & Chất lượng",
                icon: ShieldAlert,
                badge:
                  security && security.open_alerts_count > 0
                    ? security.open_alerts_count
                    : null,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-zinc-900 text-white shadow-xs dark:bg-white dark:text-zinc-900"
                    : "bg-white text-zinc-600 ring-1 ring-inset ring-zinc-200/80 hover:bg-zinc-100 hover:text-zinc-900 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
                {tab.badge !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                      active
                        ? "bg-white/20 text-white dark:bg-zinc-900/20 dark:text-zinc-900"
                        : tab.id === "risk"
                          ? "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                          : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Graceful Error Banner */}
      {errors.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            Một số nguồn dữ liệu chưa phản hồi
          </div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: EXECUTIVE OVERVIEW                                          */}
      {/* ================================================================== */}
      {activeTab === "overview" && (
        <div className={`space-y-6 transition-opacity ${loading ? "opacity-65" : "opacity-100"}`}>
          {/* Row 1: 5 Production KPI Cards with PoP Delta Badges */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
                <span>Doanh thu thuần</span>
                <Wallet className="h-4 w-4 text-zinc-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="text-xl font-bold tracking-tight tabular-nums">
                  {kpis ? formatCompactVnd(kpis.net_revenue_vnd) : "—"}
                </p>
                <DeltaBadge value={deltas?.net_revenue_pct} />
              </div>
              <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                Doanh thu gộp: {kpis ? formatCompactVnd(kpis.gross_revenue_vnd) : "—"}
              </p>
            </div>

            <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
                <span>Tiền thực nhận</span>
                <Sparkles className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="text-xl font-bold tracking-tight tabular-nums text-emerald-700 dark:text-emerald-400">
                  {kpis ? formatCompactVnd(kpis.net_payout_vnd) : "—"}
                </p>
                <DeltaBadge value={deltas?.net_payout_pct} />
              </div>
              <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                Phí sàn &amp; thuế:{" "}
                {kpis
                  ? formatCompactVnd(kpis.marketplace_fee_vnd + kpis.tax_withheld_vnd)
                  : "—"}
              </p>
            </div>

            <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
                <span>Đơn thành công &amp; AOV</span>
                <ShoppingBag className="h-4 w-4 text-zinc-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="text-xl font-bold tracking-tight tabular-nums">
                  {kpis ? numberFormatter.format(kpis.order_count) : "—"}
                </p>
                <DeltaBadge value={deltas?.order_count_pct} />
              </div>
              <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                AOV: {kpis ? formatVnd(kpis.aov_vnd) : "—"}
              </p>
            </div>

            <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
                <span>Biên lợi nhuận CM2</span>
                <TrendingUp className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="text-xl font-bold tracking-tight tabular-nums">
                  {kpis ? formatPct(kpis.cm2_margin_pct) : "—"}
                </p>
                <DeltaBadge value={deltas?.cm2_margin_pp} unit="pp" />
              </div>
              <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                Biên gộp: {kpis ? formatPct(kpis.gross_margin_pct) : "—"} ·{" "}
                {kpis ? formatCompactVnd(kpis.cm2_vnd) : "—"}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab("risk")}
              className="rounded-2xl border border-zinc-200/80 bg-white p-4 text-left shadow-xs transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
            >
              <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
                <span>Tỷ lệ Hủy &amp; Hoàn</span>
                <RotateCcw className="h-4 w-4 text-rose-500" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="text-xl font-bold tracking-tight tabular-nums">
                  {kpis ? formatPct(combinedCancelReturnPct) : "—"}
                </p>
                <DeltaBadge value={deltas?.cancel_return_rate_pp} unit="pp" invertPolarity />
              </div>
              <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                Hủy {kpis ? formatPct(kpis.cancel_rate_pct) : "—"} · Hoàn{" "}
                {kpis ? formatPct(kpis.return_rate_pct) : "—"}
              </p>
            </button>
          </section>

          {/* Row 2: D/W/M Revenue Chart (with PoP Dashed Overlay) + Commercial Waterfall */}
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Activity className="h-4 w-4 text-indigo-600" />
                    Xu hướng Doanh thu
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {filters.channel !== "ALL" || filters.warehouseCode !== "ALL"
                      ? `Đang lọc: ${filters.channel !== "ALL" ? filters.channel : "Tất cả kênh"} · ${filters.warehouseCode !== "ALL" ? filters.warehouseCode : "Tất cả kho"}`
                      : "Đường liền: Kỳ này · Đường nét đứt: Kỳ liền trước"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(overview?.previous_daily_series?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCompareOverlay((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        showCompareOverlay
                          ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300"
                          : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                      }`}
                    >
                      {showCompareOverlay ? "✓ So với kỳ trước" : "So với kỳ trước"}
                    </button>
                  )}

                  <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 text-[11px] font-semibold dark:bg-zinc-800">
                    {(
                      [
                        { id: "D", label: "Ngày" },
                        { id: "W", label: "Tuần" },
                        { id: "M", label: "Tháng" },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setChartGranularity(g.id)}
                        className={`rounded-md px-2.5 py-1 transition ${
                          chartGranularity === g.id
                            ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-white"
                            : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400"
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <RevenueTimeSeriesChart
                data={overview?.daily_series ?? []}
                previousData={overview?.previous_daily_series ?? []}
                granularity={chartGranularity}
                showCompare={showCompareOverlay}
                quickFixLabel={
                  filters.channel === "SHOPEE" || filters.channel === "TIKTOK"
                    ? "Chuyển sang Kho Tổng (HUB-HCM)"
                    : filters.channel === "POS" && filters.warehouseCode === "HUB-HCM"
                      ? "Xem tất cả cửa hàng bán lẻ"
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

            {/* Commercial Waterfall: GMV -> Net Payout */}
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4">
                <h2 className="text-base font-semibold">Cầu nối Dòng tiền (GMV → Thực nhận)</h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Khấu trừ chiết khấu, hoàn trả, phí sàn &amp; thuế NĐ 117/2025
                </p>
              </div>
              <div className="space-y-3">
                {waterfallSteps.map((step) => (
                  <div
                    key={step.label}
                    className={
                      step.highlight
                        ? "rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30"
                        : ""
                    }
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={
                          step.highlight
                            ? "font-semibold text-emerald-900 dark:text-emerald-200"
                            : "text-zinc-600 dark:text-zinc-300"
                        }
                      >
                        {step.label}
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          step.highlight
                            ? "text-emerald-700 dark:text-emerald-400"
                            : step.isDeduction
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-zinc-900 dark:text-zinc-100"
                        }`}
                      >
                        {step.value < 0
                          ? `-${formatCompactVnd(Math.abs(step.value))}`
                          : formatCompactVnd(step.value)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${step.tone}`}
                        style={{ width: `${Math.max(step.pct, step.value !== 0 ? 2 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Row 3: Channel P&L Comparison Table + Actionable Alerts Strip */}
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Bảng P&amp;L hiệu quả theo Kênh bán</h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Bấm vào dòng kênh để lọc chéo toàn màn hình · CM2 = Doanh thu − Giá vốn − Phí
                    sàn − Thuế
                  </p>
                </div>
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  {filters.warehouseCode !== "ALL" ? `Tại ${filters.warehouseCode}` : "Toàn hệ thống"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                    <tr>
                      <th className="py-2">Kênh</th>
                      <th className="py-2 text-right">Đơn hàng</th>
                      <th className="py-2 text-right">Doanh thu (₫)</th>
                      <th className="py-2 text-right">Phí &amp; Thuế (₫)</th>
                      <th className="py-2 text-right">Thực nhận (₫)</th>
                      <th className="py-2 text-right">Biên CM2</th>
                      <th className="py-2 text-right">AOV (₫)</th>
                      <th className="py-2 text-right">Hủy / Hoàn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {displayChannels.map((ch) => {
                      const hasOrders = ch.order_count > 0;
                      const isSelected = filters.channel === ch.channel;
                      const isUnavailable = !hasOrders && !isSelected;
                      const isDimmed = filters.channel !== "ALL" && !isSelected && hasOrders;
                      const feeTax = ch.fee_vnd + ch.tax_withheld_vnd;
                      return (
                        <tr
                          key={ch.channel}
                          onClick={() => {
                            if (isUnavailable) return;
                            setFilters((prev) => ({
                              ...prev,
                              channel:
                                prev.channel === ch.channel
                                  ? "ALL"
                                  : (ch.channel as ChannelCode),
                            }));
                          }}
                          className={`transition ${
                            isSelected
                              ? "cursor-pointer bg-indigo-50/60 dark:bg-indigo-950/30"
                              : isUnavailable
                                ? "cursor-not-allowed opacity-45"
                                : "cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                          } ${isDimmed ? "opacity-55 hover:opacity-90" : ""}`}
                        >
                          <td className="py-3 pr-2">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                                {ch.channel}
                              </span>
                              {isSelected && (
                                <span className="rounded-full bg-indigo-100 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                  Đang lọc
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 text-right font-medium tabular-nums">
                            {hasOrders ? numberFormatter.format(ch.order_count) : "—"}
                          </td>
                          <td className="py-3 text-right font-medium tabular-nums">
                            {hasOrders ? formatCompactVnd(ch.gross_revenue_vnd) : "—"}
                          </td>
                          <td className="py-3 text-right tabular-nums text-zinc-600 dark:text-zinc-400">
                            {feeTax > 0 ? formatCompactVnd(feeTax) : "0 ₫"}
                          </td>
                          <td className="py-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {hasOrders ? formatCompactVnd(ch.net_payout_vnd) : "—"}
                          </td>
                          <td className="py-3 text-right font-semibold tabular-nums">
                            {hasOrders ? formatPct(ch.cm2_margin_pct) : "—"}
                          </td>
                          <td className="py-3 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                            {hasOrders ? formatCompactVnd(ch.aov_vnd) : "—"}
                          </td>
                          <td className="py-3 text-right tabular-nums">
                            {hasOrders ? formatPct(ch.cancel_rate_pct + ch.return_rate_pct) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Executive Action Center Summary Card (Routes to Tab 2 & Tab 4) */}
            <div className="flex flex-col justify-between rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div>
                <h2 className="text-base font-semibold">Hạng mục cần xử lý ngay</h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Tóm tắt ngoại lệ từ Kho hàng, Kiểm duyệt gian lận &amp; Chất lượng
                </p>

                <div className="mt-4 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab("merchandising")}
                    className="flex w-full items-center justify-between rounded-xl border border-zinc-200/80 p-3 text-left transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                  >
                    <div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Nhập bổ sung &amp; Gãy dải size
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        {urgentReplenishCount} SKU cần nhập · {brokenSizeCount} mẫu lệch size
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 tabular-nums dark:bg-amber-950/60 dark:text-amber-300">
                      Mở Tab Kho →
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("risk")}
                    className="flex w-full items-center justify-between rounded-xl border border-zinc-200/80 p-3 text-left transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                  >
                    <div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Cảnh báo gian lận chờ duyệt
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        Toàn hệ thống · Kèm quy trình xử lý chuẩn
                      </p>
                    </div>
                    <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 tabular-nums dark:bg-rose-950/60 dark:text-rose-300">
                      {security?.open_alerts_count ?? 0} cảnh báo →
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("merchandising")}
                    className="flex w-full items-center justify-between rounded-xl border border-zinc-200/80 p-3 text-left transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                  >
                    <div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Cơ hội điều chuyển nội bộ
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        Tối ưu tồn giữa Kho Tổng &amp; 3 cửa hàng
                      </p>
                    </div>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700 tabular-nums dark:bg-zinc-800 dark:text-zinc-300">
                      {merchandising?.transfer_opportunities.length ?? 0} tuyến →
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Row 4: Top 10 Best-Selling Products (SPU) */}
          <section className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">Top 10 Sản phẩm bán chạy (SPU)</h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Xếp hạng theo Doanh thu thuần trong kỳ lọc, kèm biên lãi gộp và độ phủ dải size
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("merchandising")}
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Xem chi tiết tồn kho &amp; dải size →
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2">#</th>
                    <th className="py-2">Sản phẩm &amp; Danh mục</th>
                    <th className="py-2 text-right">SL bán</th>
                    <th className="py-2 text-right">Doanh thu thuần (₫)</th>
                    <th className="py-2 text-right">Lãi gộp (₫)</th>
                    <th className="py-2 text-right">Biên gộp</th>
                    <th className="py-2 text-right">Tồn khả dụng</th>
                    <th className="py-2 text-right">Dải size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {(overview?.top_products ?? []).map((p, idx) => {
                    const hasLowSize = p.low_or_oos_sizes > 0;
                    return (
                      <tr
                        key={p.product_id}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                      >
                        <td className="py-2.5 pr-2 font-mono text-zinc-400">{idx + 1}</td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {p.product_name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-zinc-500">
                            {p.spu_code && <span className="mr-1.5 font-mono">{p.spu_code}</span>}
                            {p.category_name ? `· ${p.category_name}` : ""}
                          </p>
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums">
                          {numberFormatter.format(p.units_sold)}
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums">
                          {formatCompactVnd(p.net_revenue_vnd)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                          {formatCompactVnd(p.gross_margin_vnd)}
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatPct(p.gross_margin_pct)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {numberFormatter.format(p.available_total)} sp
                        </td>
                        <td className="py-2.5 text-right">
                          {p.total_sizes > 0 ? (
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                hasLowSize
                                  ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300"
                                  : "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300"
                              }`}
                            >
                              {hasLowSize
                                ? `${p.low_or_oos_sizes}/${p.total_sizes} size thấp`
                                : `Đủ ${p.total_sizes} size`}
                            </span>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(overview?.top_products ?? []).length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-zinc-500">
                        Chưa có dữ liệu sản phẩm bán ra cho bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: MERCHANDISING, SIZE RUNS & INVENTORY                        */}
      {/* ================================================================== */}
      {activeTab === "merchandising" && (
        <MerchandisingTab
          filters={filters}
          onSelectWarehouse={(code) => setFilters((prev) => ({ ...prev, warehouseCode: code }))}
          displayBranches={displayBranches}
          inventoryByCode={inventoryByCode}
          forecast={forecast}
          merchandising={merchandising}
          onOpenSkuDrawer={(sku) => void openSkuDrawer(sku)}
        />
      )}

      {/* ================================================================== */}
      {/* TAB 3: GROWTH, CHANNELS & CUSTOMERS                                */}
      {/* ================================================================== */}
      {activeTab === "growth" && (
        <div className="space-y-6">
          {/* Customer Mix (New vs Returning) + Online vs Retail POS Split */}
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-6 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Users className="h-4 w-4 text-indigo-600" />
                    Khách mới vs Khách quay lại
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Ngưỡng tham chiếu ngành thời trang bán lẻ: 20–40% khách quay lại
                  </p>
                </div>
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  Theo kỳ lọc
                </span>
              </div>

              {overview?.customer_mix ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>
                        Khách quay lại ({formatPct(overview.customer_mix.returning_revenue_share_pct)}{" "}
                        doanh thu)
                      </span>
                      <span className="text-zinc-500">
                        Khách mới (
                        {formatPct(100 - overview.customer_mix.returning_revenue_share_pct)})
                      </span>
                    </div>
                    <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className="h-full bg-indigo-600"
                        style={{
                          width: `${overview.customer_mix.returning_revenue_share_pct}%`,
                        }}
                      />
                      <div
                        className="h-full bg-emerald-500"
                        style={{
                          width: `${Math.max(0, 100 - overview.customer_mix.returning_revenue_share_pct)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                      <p className="text-zinc-500">Khách quay lại</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                        {formatCompactVnd(overview.customer_mix.returning_revenue_vnd)}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                        {numberFormatter.format(overview.customer_mix.returning_customers)} khách ·{" "}
                        {numberFormatter.format(overview.customer_mix.returning_orders)} đơn
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                      <p className="text-zinc-500">Khách mua lần đầu</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatCompactVnd(overview.customer_mix.new_revenue_vnd)}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                        {numberFormatter.format(overview.customer_mix.new_customers)} khách ·{" "}
                        {numberFormatter.format(overview.customer_mix.new_orders)} đơn
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-zinc-500">
                  Chưa có dữ liệu phân loại khách hàng trong kỳ lọc.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-6 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Store className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                  Tỷ trọng Online (Web / Sàn) vs Cửa hàng tại quầy (POS)
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Phân tách rõ mô hình xuất kho tổng (Online) và bán lẻ trực tiếp (POS)
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>Online &amp; Sàn ({formatPct(onlineVsPos.onlineSharePct)})</span>
                    <span>Cửa hàng POS ({formatPct(onlineVsPos.posSharePct)})</span>
                  </div>
                  <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className="h-full bg-zinc-900 dark:bg-zinc-200"
                      style={{ width: `${onlineVsPos.onlineSharePct}%` }}
                    />
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${onlineVsPos.posSharePct}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <p className="text-zinc-500">Kênh Online (WEB · SHOPEE · TIKTOK)</p>
                    <p className="mt-1 text-lg font-bold tabular-nums">
                      {formatCompactVnd(onlineVsPos.onlineRev)}
                    </p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                      {numberFormatter.format(onlineVsPos.onlineOrders)} đơn · Thực nhận{" "}
                      {formatCompactVnd(onlineVsPos.onlinePayout)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <p className="text-zinc-500">Bán lẻ tại quầy (POS · 3 chi nhánh)</p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCompactVnd(onlineVsPos.posRev)}
                    </p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                      {numberFormatter.format(onlineVsPos.posOrders)} đơn · Phí sàn 0 ₫
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Funnel + Affiliate Partners */}
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4 flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Link2 className="h-4 w-4 text-indigo-600" />
                    Phễu chuyển đổi 4 bước
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Toàn hệ thống theo kỳ lọc (bao gồm cả đơn chờ / hủy)
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 tabular-nums dark:bg-indigo-950 dark:text-indigo-300">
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
                        <span className="tabular-nums text-zinc-500">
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

            <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Hiệu quả Đối tác Affiliate</h2>
                  <p className="text-xs text-zinc-500">
                    Theo dõi mã giới thiệu, hoa hồng và doanh thu ghi nhận qua liên kết đối tác
                  </p>
                </div>
                <span className="rounded-md bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 tabular-nums dark:bg-zinc-800 dark:text-zinc-300">
                  {(funnel?.affiliate_partners ?? []).length} đối tác
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                    <tr>
                      <th className="py-2">Đối tác &amp; Mã giới thiệu</th>
                      <th className="py-2 text-right">Hoa hồng</th>
                      <th className="py-2 text-right">Đơn ghi nhận</th>
                      <th className="py-2 text-right">Doanh thu (₫)</th>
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
                                    Sao chép
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="py-3 text-right tabular-nums">
                            <span className="font-semibold">
                              {(partner.commission_rate_bps / 100).toFixed(1)}%
                            </span>
                            {commissionVnd > 0 && (
                              <span className="block text-[10px] text-zinc-500">
                                {formatCompactVnd(commissionVnd)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 text-right font-medium tabular-nums text-zinc-800 dark:text-zinc-200">
                            {numberFormatter.format(ordersCount)} đơn
                          </td>
                          <td className="py-3 text-right font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                            {formatCompactVnd(revenueVnd)}
                          </td>
                          <td className="py-3 text-right">
                            {ordersCount > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                Có doanh thu
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                                Chưa có đơn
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
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 4: RISK, FINANCE & PRODUCT QUALITY                             */}
      {/* ================================================================== */}
      {activeTab === "risk" && (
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
          returnReasonsByChannel={overview?.return_reasons_by_channel ?? []}
          forecastProducts={forecastProductOptions}
          refreshTick={refreshTick}
          onAlertUpdated={() => setRefreshTick((n) => n + 1)}
        />
      )}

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
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-zinc-500">Tồn kho hiện tại ({drawerSku.warehouse_code})</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {numberFormatter.format(drawerSku.available_qty ?? 0)} sp
                  </p>
                  <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                    Đủ bán:{" "}
                    {drawerSku.days_of_cover !== null && drawerSku.days_of_cover !== undefined
                      ? `${drawerSku.days_of_cover.toFixed(1)} ngày`
                      : "Chưa đủ dữ liệu"}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-zinc-500">Đề xuất nhập bổ sung</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                    +{numberFormatter.format(drawerSku.suggested_reorder_qty ?? 0)} sp
                  </p>
                  <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                    Dự báo 28 ngày: {drawerSku.forecast_28d_q50} ({drawerSku.forecast_28d_q10}–
                    {drawerSku.forecast_28d_q90})
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <h4 className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                  <Package className="h-4 w-4 text-indigo-600" />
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
                        <p className="mt-0.5 text-base font-bold tabular-nums">
                          {numberFormatter.format(drawerForecast.forecast_28d_q50)} sp
                        </p>
                        <p className="text-[10px] tabular-nums text-zinc-500">
                          Khoảng {drawerForecast.forecast_28d_q10}–{drawerForecast.forecast_28d_q90}{" "}
                          sp
                        </p>
                      </div>
                      <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-900">
                        <p className="text-[11px] text-zinc-500">Bán 7 ngày gần nhất</p>
                        <p className="mt-0.5 text-base font-bold tabular-nums">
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
                        <span className="font-bold tabular-nums">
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
