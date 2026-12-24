import {
  type AnalyticsChannel,
  type ForecastResponseV2,
  type FunnelResponseV2,
  type MerchandisingResponseV2,
  type OverviewResponseV2,
  type SecurityHealthResponseV2,
  type VocQcSummaryResponseV2,
  type WarehouseCode,
} from "./contracts";
import { AnalyticsApiError, parseProblemResponse } from "./problem";

const DEFAULT_TIMEOUT_MS = 45_000;

function getAnalyticsApiBase(): string {
  if (typeof window !== "undefined") {
    return "/api/backend";
  }
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  )
    .trim()
    .replace(/\/+$/, "");
}

function buildCombinedSignal(
  callerSignal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("Request timed out", "AbortError"));
  }, timeoutMs);

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason ?? new DOMException("Aborted", "AbortError"));
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      onCallerAbort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (callerSignal) {
        callerSignal.removeEventListener("abort", onCallerAbort);
      }
    },
  };
}

export async function fetchAnalyticsJson<T>(
  path: string,
  params: URLSearchParams,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<T> {
  const qs = params.toString();
  const url = `${getAnalyticsApiBase()}/api/v1/analytics${path}${qs ? `?${qs}` : ""}`;
  const { signal, cleanup } = buildCombinedSignal(options?.signal, options?.timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json, application/problem+json" },
      credentials: "include",
      cache: "no-store",
      signal,
    });

    if (!res.ok) {
      throw await parseProblemResponse(res);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof AnalyticsApiError) throw err;
    throw err;
  } finally {
    cleanup();
  }
}

export interface OverviewQueryParams {
  start_date: string;
  end_date: string;
  channel?: AnalyticsChannel;
  warehouse_code?: WarehouseCode;
}

export function fetchOverviewV2(
  query: OverviewQueryParams,
  signal?: AbortSignal,
): Promise<OverviewResponseV2> {
  const params = new URLSearchParams();
  params.set("start_date", query.start_date);
  params.set("end_date", query.end_date);
  if (query.channel) params.set("channel", query.channel);
  if (query.warehouse_code) params.set("warehouse_code", query.warehouse_code);
  return fetchAnalyticsJson<OverviewResponseV2>("/overview", params, { signal });
}

export interface MerchandisingQueryParams {
  warehouse_code?: WarehouseCode;
  limit?: number;
  cursor?: string | null;
}

export function fetchMerchandisingV2(
  query: MerchandisingQueryParams,
  signal?: AbortSignal,
): Promise<MerchandisingResponseV2> {
  const params = new URLSearchParams();
  if (query.warehouse_code) params.set("warehouse_code", query.warehouse_code);
  if (query.limit) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  return fetchAnalyticsJson<MerchandisingResponseV2>("/merchandising", params, { signal });
}

export interface FunnelQueryParams {
  start_date: string;
  end_date: string;
  utm_source?: string;
}

export function fetchFunnelV2(
  query: FunnelQueryParams,
  signal?: AbortSignal,
): Promise<FunnelResponseV2> {
  const params = new URLSearchParams();
  params.set("start_date", query.start_date);
  params.set("end_date", query.end_date);
  if (query.utm_source) params.set("utm_source", query.utm_source);
  return fetchAnalyticsJson<FunnelResponseV2>("/funnel", params, { signal });
}

export function fetchSecurityHealthV2(
  limit = 20,
  signal?: AbortSignal,
): Promise<SecurityHealthResponseV2> {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  return fetchAnalyticsJson<SecurityHealthResponseV2>("/security-health", params, { signal });
}

export interface ForecastQueryParams {
  warehouse_code?: WarehouseCode;
  limit?: number;
}

export function fetchForecastV2(
  query: ForecastQueryParams,
  signal?: AbortSignal,
): Promise<ForecastResponseV2> {
  const params = new URLSearchParams();
  if (query.warehouse_code) params.set("warehouse_code", query.warehouse_code);
  if (query.limit) params.set("limit", String(query.limit));
  return fetchAnalyticsJson<ForecastResponseV2>("/forecast", params, { signal });
}

export function fetchVocQcV2(
  limit = 15,
  signal?: AbortSignal,
): Promise<VocQcSummaryResponseV2> {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  return fetchAnalyticsJson<VocQcSummaryResponseV2>("/voc-qc", params, { signal });
}

export function buildCsvExportHref(
  kind: "po" | "transfers",
  filters: {
    start_date?: string;
    end_date?: string;
    channel?: AnalyticsChannel;
    warehouse_code?: WarehouseCode;
    bom?: boolean;
  },
): string {
  const params = new URLSearchParams();
  if (filters.start_date) params.set("start_date", filters.start_date);
  if (filters.end_date) params.set("end_date", filters.end_date);
  if (filters.channel) params.set("channel", filters.channel);
  if (filters.warehouse_code) params.set("warehouse_code", filters.warehouse_code);
  if (filters.bom === false) params.set("bom", "false");
  const qs = params.toString();
  return `/api/analytics/export/${kind}${qs ? `?${qs}` : ""}`;
}
