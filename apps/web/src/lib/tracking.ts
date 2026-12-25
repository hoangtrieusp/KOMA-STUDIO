"use client";

/**
 * Digital Marketing Event Tracking & 30-Day UTM / Affiliate Attribution.
 * - Persists both First-Touch and Last Non-Direct Click attribution for 30 days
 *   across localStorage and a first-party SameSite=Lax cookie.
 * - Routes strictly through same-origin BFF (/api/backend/api/v1/reviews-cms/events)
 *   to stay resilient against ad-blockers that block /track, /pixel, /collect paths.
 * - Flushes queued events via navigator.sendBeacon on visibilitychange (hidden)
 *   and supports purchase deduplication by order_id + optional GA4 (VND) bridge.
 */

export type MarketingEventType =
  | "page_view"
  | "product_view"
  | "click"
  | "add_to_cart"
  | "begin_checkout"
  | "purchase";

export interface MarketingAttribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  ref_code?: string;
  captured_at?: string;
}

export interface AttributionSnapshot {
  firstTouch: MarketingAttribution | null;
  lastTouch: MarketingAttribution | null;
}

export type MarketingDeviceType = "desktop" | "mobile" | "tablet" | "unknown";

export interface TrackEventInput {
  event_type: MarketingEventType;
  source_surface?: string;
  device_type?: MarketingDeviceType;
  variant_id?: string;
  rec_request_id?: string;
  /** Used client-side for purchase deduplication and optional GA4 transaction_id. */
  order_id?: string;
  /** Used client-side for optional GA4 value in VND. */
  value_vnd?: number;
  /** Prefer navigator.sendBeacon when available (e.g. before navigation). */
  use_beacon?: boolean;
}

interface BackendTrackingPayload {
  session_id: string;
  event_type: MarketingEventType;
  source_surface: string;
  device_type: MarketingDeviceType;
  variant_id: string | null;
  rec_request_id: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  ref_code: string | null;
}

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
    gtag?: (...args: unknown[]) => void;
  }
}

export function detectDeviceType(): MarketingDeviceType {
  if (typeof window === "undefined") return "unknown";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return "mobile";
  const width = window.innerWidth;
  if (width > 0 && width < 768) return "mobile";
  if (width >= 768 && width <= 1024) return "tablet";
  return "desktop";
}

const EVENTS_ENDPOINT = "/api/backend/api/v1/reviews-cms/events";
const LEGACY_ATTRIBUTION_KEY = "koma_marketing_attribution_v1";
const FIRST_TOUCH_KEY = "koma_marketing_attr_first_v2";
const LAST_TOUCH_KEY = "koma_marketing_attr_last_v2";
const ATTR_COOKIE_NAME = "koma_attr_v2";
const SESSION_KEY = "koma_marketing_session_v1";
const AFFILIATE_CLICK_DEDUP_KEY = "koma_aff_click_seen_v1";
const PURCHASE_DEDUP_KEY = "koma_purchase_dedup_v1";
const PURCHASE_DEDUP_MAX_IDS = 100;
const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ATTRIBUTION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const BEACON_MAX_BYTES = 60 * 1024; // Safety margin below 64 KiB spec cap

const pendingBeaconPayloads: BackendTrackingPayload[] = [];
let visibilityListenerAttached = false;

function hasAttributionFields(attr: MarketingAttribution | null | undefined): boolean {
  if (!attr) return false;
  return Boolean(
    attr.utm_source ||
      attr.utm_medium ||
      attr.utm_campaign ||
      attr.utm_content ||
      attr.utm_term ||
      attr.ref_code,
  );
}

function isExpired(attr: MarketingAttribution): boolean {
  if (!attr.captured_at) return false;
  const ts = Date.parse(attr.captured_at);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts > ATTRIBUTION_TTL_MS;
}

function readJsonStorage(storage: Storage, key: string): MarketingAttribution | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MarketingAttribution;
    if (!hasAttributionFields(parsed) || isExpired(parsed)) {
      storage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function readCookieAttribution(): MarketingAttribution | null {
  if (typeof document === "undefined") return null;
  try {
    const prefix = `${ATTR_COOKIE_NAME}=`;
    const match = document.cookie
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(prefix));
    if (!match) return null;
    const parsed = JSON.parse(decodeURIComponent(match.slice(prefix.length))) as MarketingAttribution;
    if (!hasAttributionFields(parsed) || isExpired(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCookieAttribution(attr: MarketingAttribution): void {
  if (typeof document === "undefined") return;
  try {
    const encoded = encodeURIComponent(JSON.stringify(attr));
    const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ATTR_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${ATTRIBUTION_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie storage restrictions
  }
}

export function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "ssr-session";
  const existing = window.sessionStorage.getItem(SESSION_KEY);
  if (existing) return existing;
  const created =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  window.sessionStorage.setItem(SESSION_KEY, created);
  return created;
}

export function captureAttributionFromUrl(search: string): MarketingAttribution {
  const params = new URLSearchParams(search);
  const next: MarketingAttribution = {};
  const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
  for (const key of keys) {
    const val = params.get(key)?.trim();
    if (val) next[key] = val.slice(0, 120);
  }
  const ref = (params.get("ref") || params.get("ref_code"))?.trim();
  if (ref) {
    next.ref_code = ref.slice(0, 64);
    if (!next.utm_source) next.utm_source = "affiliate";
    if (!next.utm_medium) next.utm_medium = "affiliate";
  }

  if (typeof window !== "undefined" && hasAttributionFields(next)) {
    const stamped: MarketingAttribution = {
      ...next,
      captured_at: new Date().toISOString(),
    };
    try {
      const existingFirst = readJsonStorage(window.localStorage, FIRST_TOUCH_KEY);
      if (!existingFirst) {
        window.localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(stamped));
      }
      window.localStorage.setItem(LAST_TOUCH_KEY, JSON.stringify(stamped));
      window.sessionStorage.setItem(LEGACY_ATTRIBUTION_KEY, JSON.stringify(stamped));
    } catch {
      // Fallback to cookie only when storage is blocked
    }
    writeCookieAttribution(stamped);
    return stamped;
  }

  return next;
}

export function getAttributionSnapshot(): AttributionSnapshot {
  if (typeof window === "undefined") {
    return { firstTouch: null, lastTouch: null };
  }
  const firstTouch = readJsonStorage(window.localStorage, FIRST_TOUCH_KEY);
  const lastTouch =
    readJsonStorage(window.localStorage, LAST_TOUCH_KEY) ??
    readJsonStorage(window.sessionStorage, LEGACY_ATTRIBUTION_KEY) ??
    readCookieAttribution();
  return {
    firstTouch: firstTouch ?? lastTouch,
    lastTouch,
  };
}

export function getStoredAttribution(): MarketingAttribution {
  const { lastTouch } = getAttributionSnapshot();
  return lastTouch ?? {};
}

export function shouldEmitAffiliateClick(refCode: string): boolean {
  if (typeof window === "undefined" || !refCode) return false;
  const normalized = refCode.trim().toUpperCase();
  try {
    const seen = window.sessionStorage.getItem(AFFILIATE_CLICK_DEDUP_KEY) || "";
    const set = new Set(seen ? seen.split(",") : []);
    if (set.has(normalized)) return false;
    set.add(normalized);
    window.sessionStorage.setItem(AFFILIATE_CLICK_DEDUP_KEY, Array.from(set).join(","));
    return true;
  } catch {
    return true;
  }
}

export function shouldEmitPurchase(orderId: string): boolean {
  if (typeof window === "undefined" || !orderId.trim()) return true;
  const normalized = orderId.trim();
  try {
    const raw = window.localStorage.getItem(PURCHASE_DEDUP_KEY);
    const ids = raw ? (JSON.parse(raw) as string[]) : [];
    const safeIds = Array.isArray(ids) ? ids : [];
    if (safeIds.includes(normalized)) return false;
    const next = [...safeIds, normalized].slice(-PURCHASE_DEDUP_MAX_IDS);
    window.localStorage.setItem(PURCHASE_DEDUP_KEY, JSON.stringify(next));
    return true;
  } catch {
    return true;
  }
}

function sendViaBeacon(payload: BackendTrackingPayload): boolean {
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") {
    return false;
  }
  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length > BEACON_MAX_BYTES) return false;
    const blob = new Blob([serialized], { type: "application/json" });
    return navigator.sendBeacon(EVENTS_ENDPOINT, blob);
  } catch {
    return false;
  }
}

function ensureVisibilityBeaconFlush(): void {
  if (visibilityListenerAttached || typeof document === "undefined") return;
  visibilityListenerAttached = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden" || pendingBeaconPayloads.length === 0) return;
    while (pendingBeaconPayloads.length > 0) {
      const next = pendingBeaconPayloads.shift();
      if (next) sendViaBeacon(next);
    }
  });
}

function pushGa4Event(input: TrackEventInput, attribution: MarketingAttribution): void {
  if (typeof window === "undefined") return;
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  if (!gaId) return;

  const eventMap: Record<MarketingEventType, string> = {
    page_view: "page_view",
    product_view: "view_item",
    click: "select_promotion",
    add_to_cart: "add_to_cart",
    begin_checkout: "begin_checkout",
    purchase: "purchase",
  };
  const gaEventName = eventMap[input.event_type];

  window.dataLayer = window.dataLayer || [];
  if (
    input.event_type === "product_view" ||
    input.event_type === "add_to_cart" ||
    input.event_type === "begin_checkout" ||
    input.event_type === "purchase"
  ) {
    // Clear previous ecommerce object per GA4 official guidance
    window.dataLayer.push({ ecommerce: null });
  }

  const params: Record<string, unknown> = {
    currency: "VND",
    source_surface: input.source_surface || "storefront",
    utm_source: attribution.utm_source || undefined,
    utm_medium: attribution.utm_medium || undefined,
    utm_campaign: attribution.utm_campaign || undefined,
    utm_content: attribution.utm_content || undefined,
    utm_term: attribution.utm_term || undefined,
    ref_code: attribution.ref_code || undefined,
  };

  if (input.event_type === "purchase") {
    if (input.order_id) params.transaction_id = input.order_id;
    if (typeof input.value_vnd === "number" && input.value_vnd >= 0) {
      params.value = Math.round(input.value_vnd);
    }
  } else if (typeof input.value_vnd === "number" && input.value_vnd >= 0) {
    params.value = Math.round(input.value_vnd);
  }

  if (typeof window.gtag === "function") {
    window.gtag("event", gaEventName, params);
  } else {
    window.dataLayer.push({ event: gaEventName, ...params });
  }
}

export async function trackMarketingEvent(input: TrackEventInput): Promise<void> {
  if (typeof window === "undefined") return;
  if (input.event_type === "purchase" && input.order_id && !shouldEmitPurchase(input.order_id)) {
    return;
  }

  ensureVisibilityBeaconFlush();

  const attribution = getStoredAttribution();
  const payload: BackendTrackingPayload = {
    session_id: getOrCreateSessionId(),
    event_type: input.event_type,
    source_surface: input.source_surface || "storefront",
    device_type: input.device_type ?? detectDeviceType(),
    variant_id: input.variant_id || null,
    rec_request_id: input.rec_request_id || null,
    utm_source: attribution.utm_source ?? null,
    utm_medium: attribution.utm_medium ?? null,
    utm_campaign: attribution.utm_campaign ?? null,
    utm_content: attribution.utm_content ?? null,
    ref_code: attribution.ref_code ?? null,
  };

  pushGa4Event(input, attribution);

  // If the page is already hidden or caller prefers beacon, send via sendBeacon first
  if (input.use_beacon || (typeof document !== "undefined" && document.visibilityState === "hidden")) {
    if (sendViaBeacon(payload)) return;
  }

  try {
    await fetch(EVENTS_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Queue failed event for unload-safe sendBeacon retry on visibilitychange
    pendingBeaconPayloads.push(payload);
    if (pendingBeaconPayloads.length > 20) pendingBeaconPayloads.shift();
  }
}
