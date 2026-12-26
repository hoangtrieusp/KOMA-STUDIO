import type { components } from "@koma/contracts/api-types";

export const ANALYTICS_CHANNELS = ["WEB", "SHOPEE", "TIKTOK", "POS"] as const;
export type AnalyticsChannel = (typeof ANALYTICS_CHANNELS)[number];

export const WAREHOUSE_CODES = ["HUB-HCM", "HCM-Q1", "HCM-TD", "HN-CG"] as const;
export type WarehouseCode = (typeof WAREHOUSE_CODES)[number];

export const ANALYTICS_TABS = ["overview", "merchandising", "growth", "voc", "risk"] as const;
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

// Single Source of Truth derived directly from generated @koma/contracts/api-types
export type RoundingMeta = components["schemas"]["RoundingMeta"];
export type OverviewKpisV2 = components["schemas"]["OverviewKPIs"];
export type ChannelBreakdownRowV2 = components["schemas"]["ChannelBreakdownItem"];
export type OverviewDeltasV2 = components["schemas"]["OverviewDeltas"];
export type OverviewResponseV2 = components["schemas"]["OverviewResponse"];
export type DailyRevenuePointV2 = components["schemas"]["DailyRevenuePoint"];
export type DeadStockItemV2 = components["schemas"]["DeadStockItem"];
export type DeadStockSummaryV2 = components["schemas"]["DeadStockSummary"];
export type MerchandisingResponseV2 = components["schemas"]["MerchandisingResponse"];
export type FunnelResponseV2 = components["schemas"]["FunnelResponse"];
export type ForecastResponseV2 = components["schemas"]["ForecastResponse"];
export type SecurityHealthResponseV2 = components["schemas"]["SecurityHealthResponse"];
export type VocQcSummaryResponseV2 = components["schemas"]["VocQcSummaryResponse"];
export type AnomalyAlertItemV2 = components["schemas"]["AnomalyAlertItem"];
export type AffiliatePartnerItemV2 = components["schemas"]["AffiliatePartnerItem"];
export type UtmBreakdownItemV2 = components["schemas"]["UtmBreakdownItem"];
export type DeviceBreakdownItemV2 = components["schemas"]["DeviceBreakdownItem"];
export type UtmCampaignBreakdownItemV2 = components["schemas"]["UtmCampaignBreakdownItem"];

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

export function normalizeAgingBuckets(
  raw?: Record<string, number> | null,
): Record<AgingBucketKey, number> {
  return {
    "30_59d": raw?.["30_59d"] ?? 0,
    "60_89d": raw?.["60_89d"] ?? 0,
    "90_119d": raw?.["90_119d"] ?? 0,
    "120d_plus": raw?.["120d_plus"] ?? 0,
  };
}
