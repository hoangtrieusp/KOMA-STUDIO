export const ANALYTICS_CHANNELS = ["WEB", "SHOPEE", "TIKTOK", "POS"] as const;
export type AnalyticsChannel = (typeof ANALYTICS_CHANNELS)[number];

export const WAREHOUSE_CODES = ["HUB-HCM", "HCM-Q1", "HCM-TD", "HN-CG"] as const;
export type WarehouseCode = (typeof WAREHOUSE_CODES)[number];

export const ANALYTICS_TABS = ["overview", "merchandising", "growth", "risk"] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];

export const AGING_BUCKET_KEYS = ["30_59d", "60_89d", "90_119d", "120d_plus"] as const;
export type AgingBucketKey = (typeof AGING_BUCKET_KEYS)[number];

export interface AnalyticsQueryFilters {
  start_date: string;
  end_date: string;
  channel?: AnalyticsChannel;
  warehouse_code?: WarehouseCode;
  tab: AnalyticsTab;
}

export interface RoundingMeta {
  currency: "VND";
  unit: "integer" | string;
  policy: string;
  max_reconciliation_delta_vnd: number;
}

export interface OverviewKpisV2 {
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
  // Chặng 1 invariants
  cm1_vnd: number;
  cm1_margin_pct: number;
  opex_basis: "MISSING" | string;
  reported_cm2_is_cm1: boolean;
  shipping_and_other_delta_vnd: number;
}

export interface ChannelBreakdownRowV2 {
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
  cm1_vnd: number;
  cm1_margin_pct: number;
}

export interface OverviewDeltasV2 {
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

export interface OverviewResponseV2 {
  start_date: string | null;
  end_date: string | null;
  channel: string | null;
  warehouse_code: string | null;
  kpis: OverviewKpisV2;
  previous_kpis: OverviewKpisV2 | null;
  deltas: OverviewDeltasV2 | null;
  daily_series: Array<{
    revenue_date: string;
    order_count: number;
    gross_subtotal_vnd: number;
    discount_total_vnd: number;
    gross_revenue_vnd: number;
  }>;
  previous_daily_series: Array<{
    revenue_date: string;
    order_count: number;
    gross_subtotal_vnd: number;
    discount_total_vnd: number;
    gross_revenue_vnd: number;
  }>;
  channel_breakdown: ChannelBreakdownRowV2[];
  branch_breakdown: Array<{
    warehouse_id: string;
    warehouse_code: string;
    warehouse_name: string;
    is_hub: boolean;
    net_revenue_vnd: number;
    cogs_vnd: number;
    gross_margin_vnd: number;
    margin_pct: number;
  }>;
  top_products: Array<{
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
  }>;
  customer_mix: Record<string, number> | null;
  return_reasons_by_channel: Array<Record<string, string | number>>;
  rounding_meta?: RoundingMeta;
}

export interface DeadStockItemV2 {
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

export interface DeadStockSummaryV2 {
  total_dead_skus: number;
  total_dead_units: number;
  tied_capital_vnd: number;
  aging_buckets: Record<AgingBucketKey, number>;
  items: DeadStockItemV2[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface MerchandisingResponseV2 {
  warehouse_code: string | null;
  broken_size_runs: Array<{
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
    size_breakdown: Array<{ size: string; available: number; status: string }>;
  }>;
  dead_stock: DeadStockSummaryV2;
  transfer_opportunities: Array<{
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
  }>;
}

export function isAnalyticsChannel(value: string | null | undefined): value is AnalyticsChannel {
  return typeof value === "string" && (ANALYTICS_CHANNELS as readonly string[]).includes(value);
}

export function isWarehouseCode(value: string | null | undefined): value is WarehouseCode {
  return typeof value === "string" && (WAREHOUSE_CODES as readonly string[]).includes(value);
}

export function isAnalyticsTab(value: string | null | undefined): value is AnalyticsTab {
  return typeof value === "string" && (ANALYTICS_TABS as readonly string[]).includes(value);
}

export function getDeadStockRowKey(item: Pick<DeadStockItemV2, "variant_id" | "warehouse_code">): string {
  return `${item.variant_id}::${item.warehouse_code}`;
}
