"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import {
  captureAttributionFromUrl,
  shouldEmitAffiliateClick,
  trackMarketingEvent,
} from "@/lib/tracking";

/**
 * Captures UTM / affiliate (`?ref=`) attribution on every route & query change
 * into 30-day persistent storage (First-Touch + Last Non-Direct Click), emits
 * a deduplicated `click` event for inbound affiliate links, and logs `page_view`
 * through the same-origin BFF.
 */
export function AttributionCapture() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();

  useEffect(() => {
    const attribution = captureAttributionFromUrl(searchStr ? `?${searchStr}` : "");
    if (attribution.ref_code && shouldEmitAffiliateClick(attribution.ref_code)) {
      void trackMarketingEvent({
        event_type: "click",
        source_surface: "affiliate",
      });
    }
    void trackMarketingEvent({
      event_type: "page_view",
      source_surface: attribution.ref_code ? "affiliate" : "storefront",
    });
  }, [pathname, searchStr]);

  return null;
}
