"use client";

import { useEffect, useState } from "react";

const SESSION_KEY = "koma_api_warmed_v1";

/**
 * Silently warms up the Render Free API on initial page load.
 * Shows a non-intrusive Vietnamese notice ONLY if the API takes >2.5s to respond
 * (indicating a cold start), then auto-dismisses once ready.
 */
export function BackendWarmupBanner() {
  const [phase, setPhase] = useState<"idle" | "warming" | "ready">("idle");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.sessionStorage.getItem(SESSION_KEY) === "1") return;
    } catch {
      // ignore storage restrictions
    }

    let cancelled = false;
    let showedBanner = false;
    const controller = new AbortController();

    const slowTimer = window.setTimeout(() => {
      if (!cancelled) {
        showedBanner = true;
        setPhase("warming");
      }
    }, 2500);

    const runWarmup = async () => {
      const delays = [0, 3000, 6000];
      for (const delay of delays) {
        if (cancelled) return;
        if (delay > 0) {
          await new Promise((r) => window.setTimeout(r, delay));
        }
        if (cancelled) return;
        try {
          const res = await fetch("/api/health/warmup", {
            cache: "no-store",
            signal: controller.signal,
          });
          if (res.ok) {
            window.clearTimeout(slowTimer);
            try {
              window.sessionStorage.setItem(SESSION_KEY, "1");
            } catch {
              // ignore
            }
            if (!cancelled && showedBanner) {
              setPhase("ready");
              window.setTimeout(() => {
                if (!cancelled) setPhase("idle");
              }, 3000);
            }
            return;
          }
        } catch {
          // retry on transient cold-start timeout
        }
      }
      window.clearTimeout(slowTimer);
      if (!cancelled) setPhase("idle");
    };

    void runWarmup();

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      controller.abort();
    };
  }, []);

  if (dismissed || phase === "idle") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-stone-200 bg-white/95 px-4 py-3 text-xs text-stone-700 shadow-lg backdrop-blur"
    >
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          phase === "warming" ? "animate-pulse bg-amber-500" : "bg-emerald-500"
        }`}
      />
      <p className="leading-snug">
        {phase === "warming"
          ? "Máy chủ API đang khởi động từ chế độ ngủ (~15–45 giây). Dữ liệu sẽ tự tải ngay khi sẵn sàng."
          : "Máy chủ API đã sẵn sàng."}
      </p>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Đóng thông báo"
        className="ml-1 shrink-0 rounded px-1.5 py-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
      >
        ×
      </button>
    </div>
  );
}
