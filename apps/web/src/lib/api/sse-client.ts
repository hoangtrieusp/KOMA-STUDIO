"use client";

import type { components } from "@koma/contracts/api-types";

export type KomaSseEvent = components["schemas"]["KomaSseEvent"];

export interface SseSubscriptionOptions {
  channel: "koma_stock" | "koma_orders" | "koma_alerts";
  onEvent: (event: KomaSseEvent) => void;
  onError?: (err: Event) => void;
}

/**
 * EventSource client with monotonic version deduplication (`event.version > lastVersion`).
 * Returns a cleanup function compatible with React `<Activity>` and `useEffect`.
 */
export function subscribeKomaSse({
  channel,
  onEvent,
  onError,
}: SseSubscriptionOptions): () => void {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
  const url = `${baseUrl.replace(/\/$/, "")}/api/v1/events/stream?channel=${encodeURIComponent(channel)}`;
  const source = new EventSource(url, { withCredentials: true });
  let lastVersion = 0;

  source.onmessage = (msg: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(msg.data) as KomaSseEvent;
      if (typeof parsed.version === "number" && parsed.version <= lastVersion) {
        return;
      }
      if (typeof parsed.version === "number") {
        lastVersion = parsed.version;
      }
      onEvent(parsed);
    } catch {
      // Ignore malformed heartbeat frames
    }
  };

  source.onerror = (err: Event) => {
    onError?.(err);
  };

  return () => {
    source.close();
  };
}
