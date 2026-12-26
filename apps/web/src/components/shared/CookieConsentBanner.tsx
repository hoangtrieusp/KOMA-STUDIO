"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { applyConsent, CONSENT_EVENT, hasStoredConsent } from "@/lib/consent";
import { syncAttributionCookiesAfterConsent } from "@/lib/tracking";

function subscribeConsent(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(CONSENT_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CONSENT_EVENT, callback);
  };
}

export function CookieConsentBanner() {
  const alreadyConsented = useSyncExternalStore(
    subscribeConsent,
    hasStoredConsent,
    () => true
  );
  const [expanded, setExpanded] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);

  if (alreadyConsented) return null;

  const persist = (analytics: boolean, marketing: boolean) => {
    applyConsent({ analytics, marketing });
    if (marketing) {
      syncAttributionCookiesAfterConsent();
    }
    try {
      const key = "koma_anon_consent_id";
      let anonId = window.localStorage.getItem(key);
      if (!anonId) {
        anonId =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `anon_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        window.localStorage.setItem(key, anonId);
      }
      const bffBase = (process.env.NEXT_PUBLIC_BFF_BASE_URL || "/api/backend").replace(/\/+$/, "");
      void fetch(`${bffBase}/api/v1/auth/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        keepalive: true,
        body: JSON.stringify({
          anon_id: anonId,
          policy_version: "2026-12-v1",
          source_ui: "cookie_banner",
          choices: [
            { purpose: "ESSENTIAL", granted: true },
            { purpose: "ANALYTICS_COOKIE", granted: analytics },
            { purpose: "MARKETING_PIXEL", granted: marketing },
          ],
        }),
      }).catch(() => {
        // Non-blocking audit log write; UI consent remains applied locally
      });
    } catch {
      // Ignore storage/network errors so consent UI never blocks navigation
    }
  };

  return (
    <aside
      role="region"
      aria-label="Tùy chọn Cookie và quyền riêng tư"
      className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-4xl rounded-2xl border border-stone-200 bg-white/95 p-4 shadow-lg backdrop-blur sm:inset-x-6 sm:bottom-5 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-2xl text-xs leading-relaxed text-stone-700">
          <p className="font-semibold text-stone-900">
            Quyền riêng tư &amp; Cookie (Luật 91/2025/QH15)
          </p>
          <p className="mt-1">
            KOMA STUDIO sử dụng cookie thiết yếu để duy trì giỏ hàng, phiên đăng nhập và thanh toán
            an toàn. Cookie đo lường hiệu năng chỉ được bật khi bạn chủ động đồng ý. Xem chi tiết
            tại{" "}
            <Link href="/privacy" className="font-medium text-stone-900 underline">
              Chính sách Bảo vệ Dữ liệu Cá nhân
            </Link>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="min-h-9 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50"
          >
            {expanded ? "Thu gọn" : "Tùy chỉnh"}
          </button>
          <button
            type="button"
            onClick={() => persist(false, false)}
            className="min-h-9 rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-800 transition hover:bg-stone-100"
          >
            Chỉ thiết yếu
          </button>
          <button
            type="button"
            onClick={() => persist(true, true)}
            className="min-h-9 rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-stone-800"
          >
            Chấp nhận tất cả
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-2.5 border-t border-stone-200 pt-3 text-xs text-stone-700">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-medium text-stone-900">Cookie thiết yếu (Luôn bật)</p>
              <p className="text-stone-600">
                Duy trì giỏ hàng, xác thực đăng nhập, chống giả mạo CSRF và bảo mật thanh toán.
              </p>
            </div>
            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
              Bắt buộc
            </span>
          </div>

          <label className="flex cursor-pointer items-start justify-between gap-4">
            <div>
              <p className="font-medium text-stone-900">
                Cookie phân tích (analytics_storage)
              </p>
              <p className="text-stone-600">
                Đo lường tốc độ tải trang và hiệu quả tìm kiếm (mặc định tắt, không chia sẻ dữ liệu
                nhạy cảm).
              </p>
            </div>
            <input
              type="checkbox"
              checked={analyticsEnabled}
              onChange={(e) => setAnalyticsEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-stone-900"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-4">
            <div>
              <p className="font-medium text-stone-900">
                Cookie quảng cáo &amp; chuyển đổi SEM (ad_storage, ad_user_data, ad_personalization)
              </p>
              <p className="text-stone-600">
                Cho phép ghi nhận nguồn quảng cáo Google Ads (gclid) và tối ưu hóa chiến dịch theo
                Google Consent Mode v2.
              </p>
            </div>
            <input
              type="checkbox"
              checked={marketingEnabled}
              onChange={(e) => setMarketingEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-stone-900"
            />
          </label>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => persist(analyticsEnabled, marketingEnabled)}
              className="min-h-9 rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-stone-800"
            >
              Lưu lựa chọn
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
