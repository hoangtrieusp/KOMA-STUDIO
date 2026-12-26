"use client";

/**
 * Digital Marketing Event Tracking & 30-Day UTM / Affiliate Attribution.
 * - Persists both First-Touch and Last Non-Direct Click attribution for 30 days
 *   across localStorage and a first-party SameSite=Lax cookie.
 * - Normalizes UTM source aliases (fb/l.facebook.com -> facebook, tt -> tiktok, etc.)
 *   and classifies untagged organic/social document.referrer while ignoring payment gateways.
 * - Routes strictly through same-origin BFF (/api/backend/api/v1/reviews-cms/events).
 * - Flushes queued events via navigator.sendBeacon on visibilitychange (hidden),
 *   deduplicates purchase by order_id, and pushes GA4 Enhanced Ecommerce items[] (VND).
 */

export type MarketingEventType =
  | "page_view"
  | "product_view"
  | "click"
  | "add_to_cart"
  | "begin_checkout"
  | "purchase";

import { fireAdPixelEvent } from "@/lib/ad-pixels";
import { readStoredConsent } from "@/lib/consent";

export interface MarketingAttribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  fbclid?: string;
  fbc?: string;
  fbp?: string;
  ttclid?: string;
  ttp?: string;
  ref_code?: string;
  captured_at?: string;
}

export interface AttributionSnapshot {
  firstTouch: MarketingAttribution | null;
  lastTouch: MarketingAttribution | null;
}

export type MarketingDeviceType = "desktop" | "mobile" | "tablet" | "unknown";

export interface Ga4EcommerceItem {
  item_id: string;
  item_name: string;
  item_variant?: string;
  item_category?: string;
  price: number;
  quantity: number;
}

export interface TrackEventInput {
  event_type: MarketingEventType;
  source_surface?: string;
  device_type?: MarketingDeviceType;
  variant_id?: string;
  rec_request_id?: string;
  /** Used client-side for purchase deduplication and optional GA4 transaction_id. */
  order_id?: string;
  /** Used client-side for optional GA4 value in integer VND. */
  value_vnd?: number;
  /** GA4 Enhanced Ecommerce items[] required for Monetization > Ecommerce reports. */
  items?: Ga4EcommerceItem[];
  /** Prefer navigator.sendBeacon when available (e.g. before PayOS redirect). */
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

export interface ExtendedTrackingPayload extends BackendTrackingPayload {
  event_id: string;
  consent_marketing: boolean;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  fbclid: string | null;
  fbc: string | null;
  fbp: string | null;
  ttclid: string | null;
  ttp: string | null;
}

const FBC_COOKIE_NAME = "_fbc";
const FBP_COOKIE_NAME = "_fbp";
const TTP_COOKIE_NAME = "_ttp";
const FBC_COOKIE_MAX_AGE = 90 * 24 * 60 * 60; // Meta recommends 90-day server/first-party _fbc

function readRawCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  try {
    const prefix = `${name}=`;
    const match = document.cookie
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(prefix));
    return match ? decodeURIComponent(match.slice(prefix.length)) : null;
  } catch {
    return null;
  }
}

function writeFbcCookie(fbclid: string): string {
  // Exact Meta format: fb.{subdomainIndex}.{creationTimeMs (13-digit)}.{case-sensitive fbclid}
  const value = `fb.1.${Date.now()}.${fbclid}`;
  if (typeof document !== "undefined") {
    try {
      const secure =
        typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${FBC_COOKIE_NAME}=${value}; Path=/; Max-Age=${FBC_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
    } catch {
      // Ignore cookie storage restrictions
    }
  }
  return value;
}

export function generateEventId(eventType: MarketingEventType, orderId?: string): string {
  if (eventType === "purchase" && orderId?.trim()) {
    return `order_${orderId.trim()}`;
  }
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${eventType}_${crypto.randomUUID()}`;
  }
  return `${eventType}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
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
const BEACON_MAX_BYTES = 60 * 1024;

const SOURCE_ALIAS_MAP: Record<string, string> = {
  fb: "facebook",
  "facebook.com": "facebook",
  meta: "facebook",
  ig: "instagram",
  "instagram.com": "instagram",
  tt: "tiktok",
  "tiktok.com": "tiktok",
  gg: "google",
  "google.com": "google",
  "google.com.vn": "google",
  "zalo.me": "zalo_oa",
  zalo: "zalo_oa",
  "shopee.vn": "shopee",
};

import { SITE_HOST } from "@/lib/site-config";

const IGNORED_REFERRER_HOSTS = [
  "payos.vn",
  "pay.payos.vn",
  "next.payos.vn",
  "vnpay.vn",
  "momo.vn",
  SITE_HOST,
  "localhost",
  "127.0.0.1",
];

const pendingBeaconPayloads: BackendTrackingPayload[] = [];
let visibilityListenerAttached = false;

export function normalizeUtmSource(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^(www|m|l|lm|vm)\./, "");
  return SOURCE_ALIAS_MAP[cleaned] ?? cleaned;
}

function deriveReferrerAttribution(): MarketingAttribution | null {
  if (typeof document === "undefined" || !document.referrer) return null;
  try {
    const refUrl = new URL(document.referrer);
    const host = refUrl.hostname.toLowerCase();
    if (
      (typeof window !== "undefined" && host === window.location.hostname.toLowerCase()) ||
      IGNORED_REFERRER_HOSTS.some((ignored) => host === ignored || host.endsWith(`.${ignored}`))
    ) {
      return null;
    }
    if (host.includes("google.")) return { utm_source: "google", utm_medium: "organic" };
    if (host.includes("bing.com") || host.includes("coccoc.com")) {
      return { utm_source: normalizeUtmSource(host), utm_medium: "organic" };
    }
    if (host.includes("facebook.com") || host.includes("fb.com")) {
      return { utm_source: "facebook", utm_medium: "organic_social" };
    }
    if (host.includes("tiktok.com")) {
      return { utm_source: "tiktok", utm_medium: "organic_social" };
    }
    if (host.includes("instagram.com")) {
      return { utm_source: "instagram", utm_medium: "organic_social" };
    }
    if (host.includes("zalo.me")) {
      return { utm_source: "zalo_oa", utm_medium: "referral" };
    }
    return { utm_source: normalizeUtmSource(host).slice(0, 120), utm_medium: "referral" };
  } catch {
    return null;
  }
}

function hasAttributionFields(attr: MarketingAttribution | null | undefined): boolean {
  if (!attr) return false;
  return Boolean(
    attr.utm_source ||
      attr.utm_medium ||
      attr.utm_campaign ||
      attr.utm_content ||
      attr.utm_term ||
      attr.gclid ||
      attr.gbraid ||
      attr.wbraid ||
      attr.fbclid ||
      attr.ttclid ||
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

function hasAnalyticsConsent(): boolean {
  return readStoredConsent()?.analytics === true;
}

function hasMarketingConsent(): boolean {
  return readStoredConsent()?.marketing === true;
}

function persistAttribution(next: MarketingAttribution): MarketingAttribution {
  const stamped: MarketingAttribution = {
    ...next,
    captured_at: new Date().toISOString(),
  };
  const marketingGranted = hasMarketingConsent();
  try {
    window.sessionStorage.setItem(LEGACY_ATTRIBUTION_KEY, JSON.stringify(stamped));
    if (marketingGranted) {
      const existingFirst = readJsonStorage(window.localStorage, FIRST_TOUCH_KEY);
      if (!existingFirst) {
        window.localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(stamped));
      }
      window.localStorage.setItem(LAST_TOUCH_KEY, JSON.stringify(stamped));
    }
  } catch {
    // Fallback gracefully when storage is blocked
  }
  if (marketingGranted) {
    if (stamped.fbclid && !stamped.fbc) {
      stamped.fbc = writeFbcCookie(stamped.fbclid);
    }
    writeCookieAttribution(stamped);
  }
  return stamped;
}

/**
 * Called after the user explicitly grants marketing cookie consent (PDPL 91/2025/QH15)
 * to promote any in-session UTM / click-ID attribution into persistent 30d/90d cookies.
 */
export function syncAttributionCookiesAfterConsent(): void {
  if (typeof window === "undefined" || !hasMarketingConsent()) return;
  const sessionAttr = readJsonStorage(window.sessionStorage, LEGACY_ATTRIBUTION_KEY);
  if (sessionAttr && hasAttributionFields(sessionAttr)) {
    persistAttribution(sessionAttr);
  }
}

export function captureAttributionFromUrl(search: string): MarketingAttribution {
  const params = new URLSearchParams(search);
  const next: MarketingAttribution = {};
  const rawSource = params.get("utm_source")?.trim();
  if (rawSource) next.utm_source = normalizeUtmSource(rawSource).slice(0, 120);
  const rawMedium = params.get("utm_medium")?.trim();
  if (rawMedium) next.utm_medium = rawMedium.toLowerCase().slice(0, 120);
  for (const key of ["utm_campaign", "utm_content", "utm_term"] as const) {
    const val = params.get(key)?.trim();
    if (val) next[key] = val.slice(0, 120);
  }
  const gclid = params.get("gclid")?.trim();
  if (gclid) {
    next.gclid = gclid.slice(0, 128);
    if (!next.utm_source) next.utm_source = "google";
    if (!next.utm_medium) next.utm_medium = "cpc";
  }
  const gbraid = params.get("gbraid")?.trim();
  if (gbraid) {
    next.gbraid = gbraid.slice(0, 128);
    if (!next.utm_source) next.utm_source = "google";
    if (!next.utm_medium) next.utm_medium = "cpc";
  }
  const wbraid = params.get("wbraid")?.trim();
  if (wbraid) {
    next.wbraid = wbraid.slice(0, 128);
    if (!next.utm_source) next.utm_source = "google";
    if (!next.utm_medium) next.utm_medium = "cpc";
  }
  // fbclid is CASE-SENSITIVE — never lowercase or alter
  const fbclid = params.get("fbclid")?.trim();
  if (fbclid) {
    next.fbclid = fbclid.slice(0, 256);
    if (hasMarketingConsent()) {
      next.fbc = writeFbcCookie(next.fbclid);
    }
    if (!next.utm_source) next.utm_source = "facebook";
    if (!next.utm_medium) next.utm_medium = "paid_social";
  }
  const ttclid = params.get("ttclid")?.trim();
  if (ttclid) {
    next.ttclid = ttclid.slice(0, 256);
    if (!next.utm_source) next.utm_source = "tiktok";
    if (!next.utm_medium) next.utm_medium = "paid_social";
  }
  const ref = (params.get("ref") || params.get("ref_code"))?.trim();
  if (ref) {
    next.ref_code = ref.slice(0, 64);
    if (!next.utm_source) next.utm_source = "affiliate";
    if (!next.utm_medium) next.utm_medium = "affiliate";
  }

  if (typeof window !== "undefined") {
    if (hasAttributionFields(next)) {
      return persistAttribution(next);
    }
    // Fall back to external referrer classification only when no URL UTM params are present
    const fromReferrer = deriveReferrerAttribution();
    if (fromReferrer && hasAttributionFields(fromReferrer)) {
      return persistAttribution(fromReferrer);
    }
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

/**
 * Builds the full first-party S2S attribution object (including Click-IDs,
 * _fbc/_fbp/_ttp cookies, shared event_id, and marketing consent flag) for
 * forwarding to backend CAPI / Events API 2.0 / Google Data Manager API.
 */
export function buildExtendedTrackingPayload(
  input: TrackEventInput,
  eventId?: string,
): ExtendedTrackingPayload {
  const attribution = getStoredAttribution();
  const consent = readStoredConsent();
  return {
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
    event_id: eventId ?? generateEventId(input.event_type, input.order_id),
    consent_marketing: consent?.marketing === true,
    gclid: attribution.gclid ?? null,
    gbraid: attribution.gbraid ?? null,
    wbraid: attribution.wbraid ?? null,
    fbclid: attribution.fbclid ?? null,
    fbc: readRawCookie(FBC_COOKIE_NAME) ?? attribution.fbc ?? null,
    fbp: readRawCookie(FBP_COOKIE_NAME) ?? attribution.fbp ?? null,
    ttclid: attribution.ttclid ?? null,
    ttp: readRawCookie(TTP_COOKIE_NAME) ?? attribution.ttp ?? null,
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

function pushGa4Event(
  input: TrackEventInput,
  attribution: MarketingAttribution,
  eventId: string,
): void {
  if (typeof window === "undefined") return;
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "G-GKD82M2EHJ";
  if (!gaId) return;

  const hasItems = Array.isArray(input.items) && input.items.length > 0;
  const eventMap: Record<MarketingEventType, string> = {
    page_view: "page_view",
    product_view: "view_item",
    click: hasItems
      ? "select_item"
      : input.source_surface === "affiliate"
        ? "affiliate_click"
        : "select_promotion",
    add_to_cart: "add_to_cart",
    begin_checkout: "begin_checkout",
    purchase: "purchase",
  };
  const gaEventName = eventMap[input.event_type];

  const normalizedItems = hasItems
    ? input.items!.slice(0, 200).map((item) => ({
        item_id: item.item_id,
        item_name: item.item_name,
        ...(item.item_variant ? { item_variant: item.item_variant } : {}),
        ...(item.item_category ? { item_category: item.item_category } : {}),
        price: Math.max(0, Math.round(item.price)),
        quantity: Math.max(1, Math.round(item.quantity)),
      }))
    : undefined;

  const computedValue =
    typeof input.value_vnd === "number" && input.value_vnd >= 0
      ? Math.round(input.value_vnd)
      : normalizedItems
        ? normalizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
        : undefined;

  const params: Record<string, unknown> = {
    currency: "VND",
    ...(computedValue !== undefined ? { value: computedValue } : {}),
    ...(input.event_type === "purchase" && input.order_id
      ? { transaction_id: input.order_id }
      : {}),
    ...(normalizedItems ? { items: normalizedItems } : {}),
    source_surface: input.source_surface || "storefront",
    ...(attribution.utm_source ? { utm_source: attribution.utm_source } : {}),
    ...(attribution.utm_medium ? { utm_medium: attribution.utm_medium } : {}),
    ...(attribution.utm_campaign ? { utm_campaign: attribution.utm_campaign } : {}),
    ...(attribution.utm_content ? { utm_content: attribution.utm_content } : {}),
    ...(attribution.utm_term ? { utm_term: attribution.utm_term } : {}),
    ...(attribution.gclid ? { gclid: attribution.gclid } : {}),
    ...(attribution.gbraid ? { gbraid: attribution.gbraid } : {}),
    ...(attribution.wbraid ? { wbraid: attribution.wbraid } : {}),
    ...(attribution.fbclid ? { fbclid: attribution.fbclid } : {}),
    ...(attribution.ttclid ? { ttclid: attribution.ttclid } : {}),
    event_id: eventId,
    ...(attribution.ref_code ? { ref_code: attribution.ref_code } : {}),
  };

  if (typeof window.gtag === "function") {
    window.gtag("event", gaEventName, params);
    return;
  }

  window.dataLayer = window.dataLayer || [];
  if (normalizedItems) {
    window.dataLayer.push({ ecommerce: null });
    window.dataLayer.push({ event: gaEventName, ecommerce: params });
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
  const eventId = generateEventId(input.event_type, input.order_id);
  const consent = readStoredConsent();
  const marketingGranted = consent?.marketing === true;

  // Wire payload strictly matches FastAPI TrackingEventRequest (extra="forbid")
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

  pushGa4Event(input, attribution, eventId);
  fireAdPixelEvent(
    {
      event_type: input.event_type,
      event_id: eventId,
      value_vnd: input.value_vnd,
      items: input.items,
    },
    marketingGranted,
  );

  // PDPL 91/2025/QH15: only persist first-party analytics events after explicit analytics opt-in
  if (!hasAnalyticsConsent()) {
    return;
  }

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
    pendingBeaconPayloads.push(payload);
    if (pendingBeaconPayloads.length > 20) pendingBeaconPayloads.shift();
  }
}

export type Ga4RecommendedEventName =
  | "view_item_list"
  | "search"
  | "view_cart"
  | "remove_from_cart"
  | "add_shipping_info"
  | "add_payment_info";

export interface Ga4RecommendedEventInput {
  event_name: Ga4RecommendedEventName;
  items?: Ga4EcommerceItem[];
  value_vnd?: number;
  search_term?: string;
  item_list_id?: string;
  item_list_name?: string;
  shipping_tier?: string;
  payment_type?: string;
  coupon?: string;
}

/**
 * Emits GA4 Recommended Ecommerce & Discovery events (respecting Google Consent Mode v2)
 * without violating the strict backend TrackingEventRequest enum.
 */
export function trackGa4RecommendedEvent(input: Ga4RecommendedEventInput): void {
  if (typeof window === "undefined") return;
  const hasItems = Array.isArray(input.items) && input.items.length > 0;
  const normalizedItems = hasItems
    ? input.items!.slice(0, 200).map((item) => ({
        item_id: item.item_id,
        item_name: item.item_name,
        ...(item.item_variant ? { item_variant: item.item_variant } : {}),
        ...(item.item_category ? { item_category: item.item_category } : {}),
        price: Math.max(0, Math.round(item.price)),
        quantity: Math.max(1, Math.round(item.quantity)),
      }))
    : undefined;

  const computedValue =
    typeof input.value_vnd === "number" && input.value_vnd >= 0
      ? Math.round(input.value_vnd)
      : normalizedItems
        ? normalizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
        : undefined;

  const params: Record<string, unknown> = {
    ...(input.event_name !== "search" ? { currency: "VND" } : {}),
    ...(computedValue !== undefined ? { value: computedValue } : {}),
    ...(normalizedItems ? { items: normalizedItems } : {}),
    ...(input.search_term ? { search_term: input.search_term } : {}),
    ...(input.item_list_id ? { item_list_id: input.item_list_id } : {}),
    ...(input.item_list_name ? { item_list_name: input.item_list_name } : {}),
    ...(input.shipping_tier ? { shipping_tier: input.shipping_tier } : {}),
    ...(input.payment_type ? { payment_type: input.payment_type } : {}),
    ...(input.coupon ? { coupon: input.coupon } : {}),
  };

  if (typeof window.gtag === "function") {
    window.gtag("event", input.event_name, params);
    return;
  }

  window.dataLayer = window.dataLayer || [];
  if (normalizedItems) {
    window.dataLayer.push({ ecommerce: null });
    window.dataLayer.push({ event: input.event_name, ecommerce: params });
  } else {
    window.dataLayer.push({ event: input.event_name, ...params });
  }
}
