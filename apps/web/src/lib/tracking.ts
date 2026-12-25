"use client";

/**
 * Digital Marketing Event Tracking & UTM / Affiliate Attribution (Rubric B).
 * Routes strictly through same-origin BFF (/api/backend/*) to avoid cross-site issues.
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
  ref_code?: string;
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

const ATTRIBUTION_KEY = "koma_marketing_attribution_v1";
const SESSION_KEY = "koma_marketing_session_v1";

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
  const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
  for (const key of keys) {
    const val = params.get(key)?.trim();
    if (val) next[key] = val.slice(0, 120);
  }
  const ref = (params.get("ref") || params.get("ref_code"))?.trim();
  if (ref) next.ref_code = ref.slice(0, 64);

  if (typeof window !== "undefined" && Object.keys(next).length > 0) {
    window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(next));
  }
  return next;
}

export function getStoredAttribution(): MarketingAttribution {
  if (typeof window === "undefined") return {};
  const raw = window.sessionStorage.getItem(ATTRIBUTION_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as MarketingAttribution;
  } catch {
    return {};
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
    ...attribution,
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
