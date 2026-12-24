"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { captureAttributionFromUrl, trackMarketingEvent } from "@/lib/tracking";

/**
 * Rubric B: captures UTM / affiliate (`?ref=`) attribution on every navigation and
 * emits the `page_view` funnel event through the same-origin BFF.
 * Rendered once in the storefront layout; never blocks the page.
 */
export function AttributionCapture() {
  const pathname = usePathname();

  useEffect(() => {
    const attribution = captureAttributionFromUrl(window.location.search);
    void trackMarketingEvent({
      event_type: "page_view",
      source_surface: attribution.ref_code ? "affiliate" : "storefront",
    });
  }, [pathname]);

  return null;
}
