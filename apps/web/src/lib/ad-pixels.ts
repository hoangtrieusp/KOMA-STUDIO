"use client";

/**
 * Consent-gated Meta Pixel (fbq) and TikTok Pixel (ttq) client dispatchers.
 * - Uses shared event_id for browser + server (CAPI / Events API 2.0) deduplication.
 * - Uses TikTok's 2025/2026 standard event name `Purchase` (never legacy `CompletePayment`).
 * - Strictly suppressed until user explicitly opts in to marketing cookies.
 */

export type AdFunnelEventType =
  | "page_view"
  | "product_view"
  | "click"
  | "add_to_cart"
  | "begin_checkout"
  | "purchase";

export interface AdPixelItem {
  item_id: string;
  item_name: string;
  price: number;
  quantity: number;
}

export interface AdPixelDispatchInput {
  event_type: AdFunnelEventType;
  event_id: string;
  value_vnd?: number;
  items?: AdPixelItem[];
}

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    ttq?: {
      track?: (event: string, params?: Record<string, unknown>, options?: Record<string, unknown>) => void;
      page?: () => void;
      grantConsent?: () => void;
      revokeConsent?: () => void;
      holdConsent?: () => void;
    };
  }
}

export function syncAdPixelConsent(marketingGranted: boolean): void {
  if (typeof window === "undefined") return;
  if (typeof window.fbq === "function") {
    window.fbq("consent", marketingGranted ? "grant" : "revoke");
  }
  if (window.ttq) {
    if (marketingGranted && typeof window.ttq.grantConsent === "function") {
      window.ttq.grantConsent();
    } else if (!marketingGranted && typeof window.ttq.revokeConsent === "function") {
      window.ttq.revokeConsent();
    }
  }
}

const META_EVENT_MAP: Partial<Record<AdFunnelEventType, string>> = {
  page_view: "PageView",
  product_view: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  purchase: "Purchase",
};

const TIKTOK_EVENT_MAP: Partial<Record<AdFunnelEventType, string>> = {
  product_view: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  purchase: "Purchase",
};

export function fireAdPixelEvent(input: AdPixelDispatchInput, marketingGranted: boolean): void {
  if (typeof window === "undefined" || !marketingGranted) return;

  const hasItems = Array.isArray(input.items) && input.items.length > 0;
  const contentIds = hasItems ? input.items!.map((item) => item.item_id) : undefined;
  const contents = hasItems
    ? input.items!.map((item) => ({
        id: item.item_id,
        quantity: Math.max(1, Math.round(item.quantity)),
        item_price: Math.max(0, Math.round(item.price)),
      }))
    : undefined;
  const computedValue =
    typeof input.value_vnd === "number" && input.value_vnd >= 0
      ? Math.round(input.value_vnd)
      : hasItems
        ? input.items!.reduce(
            (sum, item) => sum + Math.max(0, Math.round(item.price)) * Math.max(1, Math.round(item.quantity)),
            0,
          )
        : undefined;

  const sharedParams: Record<string, unknown> = {
    currency: "VND",
    ...(computedValue !== undefined ? { value: computedValue } : {}),
    ...(contentIds ? { content_ids: contentIds, content_type: "product" } : {}),
    ...(contents ? { contents } : {}),
  };

  // Meta Pixel (fbq) with shared eventID for CAPI deduplication
  const metaEvent = META_EVENT_MAP[input.event_type];
  if (metaEvent && typeof window.fbq === "function") {
    if (metaEvent === "PageView") {
      window.fbq("track", "PageView", {}, { eventID: input.event_id });
    } else {
      window.fbq("track", metaEvent, sharedParams, { eventID: input.event_id });
    }
  }

  // TikTok Pixel (ttq) with shared event_id for Events API 2.0 deduplication
  if (window.ttq) {
    if (input.event_type === "page_view" && typeof window.ttq.page === "function") {
      window.ttq.page();
    } else {
      const tiktokEvent = TIKTOK_EVENT_MAP[input.event_type];
      if (tiktokEvent && typeof window.ttq.track === "function") {
        window.ttq.track(tiktokEvent, sharedParams, { event_id: input.event_id });
      }
    }
  }
}
