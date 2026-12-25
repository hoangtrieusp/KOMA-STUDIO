"use client";

/**
 * Digital Marketing Event Tracking & 30-Day UTM / Affiliate Attribution.
 * - Persists both First-Touch and Last Non-Direct Click attribution for 30 days
 *   across localStorage and a first-party SameSite=Lax cookie so multi-tab
 *   navigation, login, and payment redirects never drop the traffic source.
 * - Routes strictly through same-origin BFF (/api/backend/*).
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

const LEGACY_ATTRIBUTION_KEY = "koma_marketing_attribution_v1";
const FIRST_TOUCH_KEY = "koma_marketing_attr_first_v2";
const LAST_TOUCH_KEY = "koma_marketing_attr_last_v2";
const ATTR_COOKIE_NAME = "koma_attr_v2";
const SESSION_KEY = "koma_marketing_session_v1";
const AFFILIATE_CLICK_DEDUP_KEY = "koma_aff_click_seen_v1";
const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (Shopify standard)
const ATTRIBUTION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 2,592,000 seconds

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

export async function trackMarketingEvent(input: TrackEventInput): Promise<void> {
  if (typeof window === "undefined") return;
  const attribution = getStoredAttribution();
  const payload = {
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
  try {
    await fetch("/api/backend/api/v1/reviews-cms/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Non-blocking telemetry: never disrupt storefront UX
  }
}
