"use client";

import type { SecurityAlertSummary } from "./AiOpsPanels";

export type AnalyticsTab = "overview" | "merchandising" | "growth" | "risk";
export type DateRangeDays = 30 | 90 | 180 | 540;
export type ChannelCode = "ALL" | "WEB" | "SHOPEE" | "POS" | "TIKTOK";
export type BranchCode = "ALL" | "HUB-HCM" | "HCM-Q1" | "HCM-TD" | "HN-CG";

export interface FilterState {
  days: DateRangeDays;
  channel: ChannelCode;
  warehouseCode: BranchCode;
  utmSource: string;
}

export interface OverviewKPIs {
  gross_revenue_vnd: number;
  net_revenue_vnd: number;
  cogs_vnd: number;
  gross_margin_vnd: number;
  gross_margin_pct: number;
  marketplace_fee_vnd: number;
  tax_withheld_vnd: number;
  order_count: number;
  aov_vnd: number;
  gross_subtotal_vnd: number;
  discount_total_vnd: number;
  refund_total_vnd: number;
  net_payout_vnd: number;
  cm2_vnd: number;
  cm2_margin_pct: number;
  cancel_rate_pct: number;
  return_rate_pct: number;
}

export interface OverviewDeltas {
  prev_start_date: string | null;
  prev_end_date: string | null;
  net_revenue_pct: number | null;
  net_payout_pct: number | null;
  order_count_pct: number | null;
  aov_pct: number | null;
  gross_margin_pp: number | null;
  cm2_margin_pp: number | null;
  cancel_return_rate_pp: number | null;
}

export interface DailyRevenuePoint {
  revenue_date: string;
  order_count: number;
  gross_subtotal_vnd: number;
  discount_total_vnd: number;
  gross_revenue_vnd: number;
}

export interface ChannelBreakdownItem {
  channel: string;
  order_count: number;
  gross_subtotal_vnd: number;
  discount_total_vnd: number;
  gross_revenue_vnd: number;
  fee_vnd: number;
  tax_withheld_vnd: number;
  net_payout_vnd: number;
  cogs_vnd: number;
  cm2_vnd: number;
  cm2_margin_pct: number;
  aov_vnd: number;
  cancel_rate_pct: number;
  return_rate_pct: number;
  refund_vnd: number;
}

export interface BranchBreakdownItem {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  is_hub: boolean;
  net_revenue_vnd: number;
  cogs_vnd: number;
  gross_margin_vnd: number;
  margin_pct: number;
}

export interface TopProductItem {
  product_id: string;
  spu_code: string | null;
  product_name: string;
  category_name: string | null;
  units_sold: number;
  net_revenue_vnd: number;
  cogs_vnd: number;
  gross_margin_vnd: number;
  gross_margin_pct: number;
  total_sizes: number;
  low_or_oos_sizes: number;
  available_total: number;
}

export interface CustomerMixSummary {
  new_orders: number;
  returning_orders: number;
  guest_orders: number;
  new_customers: number;
  returning_customers: number;
  new_revenue_vnd: number;
  returning_revenue_vnd: number;
  guest_revenue_vnd: number;
  returning_revenue_share_pct: number;
  repeat_customer_rate_pct: number;
}

export interface ChannelReturnBreakdownItem {
  channel: string;
  total_orders: number;
  cancelled_orders: number;
  returned_orders: number;
  cancel_rate_pct: number;
  return_rate_pct: number;
  defective_returns: number;
  non_defective_returns: number;
  refund_vnd: number;
}

export interface OverviewResponse {
  start_date: string | null;
  end_date: string | null;
  channel: string | null;
  warehouse_code: string | null;
  kpis: OverviewKPIs;
  previous_kpis: OverviewKPIs | null;
  deltas: OverviewDeltas | null;
  daily_series: DailyRevenuePoint[];
  previous_daily_series: DailyRevenuePoint[];
  channel_breakdown: ChannelBreakdownItem[];
  branch_breakdown: BranchBreakdownItem[];
  top_products: TopProductItem[];
  customer_mix: CustomerMixSummary | null;
  return_reasons_by_channel: ChannelReturnBreakdownItem[];
}

export interface FunnelTotals {
  page_views: number;
  product_views: number;
  add_to_carts: number;
  begin_checkouts: number;
  purchases: number;
}

export interface FunnelConversionRates {
  view_to_product_pct: number;
  product_to_cart_pct: number;
  cart_to_checkout_pct: number;
  checkout_to_purchase_pct: number;
  overall_conversion_pct: number;
}

export interface UtmBreakdownItem {
  utm_source: string;
  page_views: number;
  product_views: number;
  add_to_carts: number;
  begin_checkouts: number;
  purchases: number;
  conversion_rate_pct: number;
}

export interface AffiliatePartnerItem {
  id: string;
  code: string;
  display_name: string;
  commission_rate_bps: number;
  status: string;
  orders_count?: number;
  revenue_vnd?: number;
  commission_vnd?: number;
}

export interface FunnelResponse {
  totals: FunnelTotals;
  conversion_rates: FunnelConversionRates;
  utm_breakdown: UtmBreakdownItem[];
  affiliate_partners: AffiliatePartnerItem[];
}

export interface WarehouseHealthItem {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  is_hub: boolean;
  total_skus: number;
  stockout_skus: number;
  low_stock_skus: number;
  inventory_value_vnd: number;
  address?: string | null;
}

export interface SkuForecastItem {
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

export interface ForecastResponse {
  warehouse_code: string | null;
  limit: number;
  warehouse_health: WarehouseHealthItem[];
  top_sku_forecasts: SkuForecastItem[];
}

export interface SizeStockCell {
  size: string;
  available: number;
  status: "OOS" | "LOW" | "OK" | string;
}

export interface BrokenSizeRunItem {
  product_id: string;
  spu_code: string | null;
  product_name: string;
  color: string | null;
  warehouse_code: string;
  is_hub: boolean;
  total_sizes: number;
  low_or_oos_sizes: number;
  total_available: number;
  min_size_available: number;
  size_breakdown: SizeStockCell[];
}

export interface DeadStockItem {
  variant_id: string;
  sku: string;
  product_name: string;
  size: string | null;
  color: string | null;
  warehouse_code: string;
  available_qty: number;
  unit_cost_vnd: number;
  tied_capital_vnd: number;
  units_sold_30d: number;
}

export interface DeadStockSummary {
  total_dead_skus: number;
  total_dead_units: number;
  tied_capital_vnd: number;
  items: DeadStockItem[];
}

export interface TransferOpportunityItem {
  variant_id: string;
  sku: string;
  product_name: string;
  size: string | null;
  color: string | null;
  donor_warehouse_code: string;
  donor_available: number;
  receiver_warehouse_code: string;
  receiver_available: number;
  suggested_transfer_qty: number;
}

export interface MerchandisingResponse {
  warehouse_code: string | null;
  broken_size_runs: BrokenSizeRunItem[];
  dead_stock: DeadStockSummary;
  transfer_opportunities: TransferOpportunityItem[];
}

export interface SecurityHealthResponse {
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

export const DATE_RANGE_OPTIONS: ReadonlyArray<{ value: DateRangeDays; label: string }> = [
  { value: 30, label: "30 ngày" },
  { value: 90, label: "90 ngày" },
  { value: 180, label: "180 ngày" },
  { value: 540, label: "Toàn bộ 540 ngày" },
];

export const CHANNEL_OPTIONS: ReadonlyArray<ChannelCode> = [
  "ALL",
  "WEB",
  "SHOPEE",
  "POS",
  "TIKTOK",
];

export const DEFAULT_FILTERS: FilterState = {
  days: 90,
  channel: "ALL",
  warehouseCode: "ALL",
  utmSource: "ALL",
};

export const WAREHOUSE_DISPLAY_NAMES: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức (Online & Sàn)",
  "HCM-Q1": "Cửa hàng Quận 1",
  "HN-CG": "Cửa hàng Cầu Giấy",
  "HCM-TD": "Cửa hàng Thủ Đức",
};

export const STOCK_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  URGENT: {
    label: "Cần nhập gấp",
    className: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300",
  },
  WATCH: {
    label: "Theo dõi nhập",
    className: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300",
  },
  HEALTHY: {
    label: "Đủ hàng",
    className: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  OVERSTOCK: {
    label: "Tồn cao",
    className: "bg-zinc-100 text-zinc-700 ring-1 ring-inset ring-zinc-500/20 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

export const FORECAST_SOURCE_LABELS: Record<string, string> = {
  m2_batch_insight: "Dự báo định kỳ",
  velocity_7d_fallback: "Ước tính nhanh theo sức bán 7 ngày",
  velocity_fallback: "Ước tính nhanh theo sức bán 7 ngày",
};

const vndFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

export const numberFormatter = new Intl.NumberFormat("vi-VN");

export function formatVnd(value: number): string {
  return vndFormatter.format(Number.isFinite(value) ? value : 0);
}

export function formatCompactVnd(value: number): string {
  if (!Number.isFinite(value)) return "0 ₫";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(2)} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1)} tr`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}k`;
  }
  return `${sign}${Math.round(abs)} ₫`;
}

export function formatPct(value: number): string {
  return `${(Number.isFinite(value) ? value : 0).toFixed(1)}%`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate;
}

export function formatFullDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate;
}

export function formatWarehouseName(code: string, fallback: string): string {
  return WAREHOUSE_DISPLAY_NAMES[code] ?? fallback;
}

export function formatPartnerName(name: string): string {
  return name.replace(/\bThu Duc\b/g, "Thủ Đức");
}

// Anchor date matches the latest completed order date in the dataset (UTC+7 safe)
export const DATA_ANCHOR_DATE = "2026-12-12";

export function computeDateWindow(days: DateRangeDays): {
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

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? "");
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csvBody = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\r\n");
  const blob = new Blob([`\uFEFF${csvBody}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
