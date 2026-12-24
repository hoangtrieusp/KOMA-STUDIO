"use client";

import { type FormEvent, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy, Link2 } from "lucide-react";
import { formatVnd } from "@/lib/format";

interface AffiliateStats {
  code?: string | null;
  status?: string;
  order_count?: number;
  pending_commission_vnd?: number;
  approved_commission_vnd?: number;
  paid_commission_vnd?: number;
  referral_link?: string | null;
}

/**
 * Affiliate link generator: builds `/?ref=<code>&utm_source=affiliate`
 * (origin resolved on the client so the same build works on every host).
 * Statistics are read from the affiliate endpoint via the same-origin BFF.
 */
export function AffiliatePanel() {
  const [stats, setStats] = useState<AffiliateStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [manualCode, setManualCode] = useState("");

  // Origin is only known in the browser: read it as an external store to avoid
  // hydration mismatch and setState-in-effect.
  const origin = useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin,
    () => "",
  );

  const loadStats = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/backend/api/v1/reviews-cms/affiliates/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401) {
        setError("Vui lòng đăng nhập để xem thống kê affiliate.");
        return;
      }
      if (!res.ok) {
        setError("Chưa tải được thống kê affiliate. Bạn vẫn có thể tạo link giới thiệu.");
        return;
      }
      setStats((await res.json()) as AffiliateStats);
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadStats(), 0);
    return () => window.clearTimeout(timer);
  }, [loadStats]);

  const activeCode = stats?.code || manualCode.trim();
  const referralLink = stats?.referral_link
    ? `${origin}${stats.referral_link}`
    : activeCode
      ? `${origin}/?ref=${encodeURIComponent(activeCode)}&utm_source=affiliate`
      : "";
  const totalCommissionVnd =
    (stats?.pending_commission_vnd ?? 0) +
    (stats?.approved_commission_vnd ?? 0) +
    (stats?.paid_commission_vnd ?? 0);

  async function handleCopy() {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Trình duyệt không cho phép sao chép tự động. Vui lòng chọn và sao chép thủ công.");
    }
  }

  function handleManualCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-neutral-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Link2 className="h-4 w-4" aria-hidden="true" />
          Link giới thiệu của bạn
        </h2>

        {loading ? (
          <p className="mt-2 text-xs text-neutral-500">Đang tải mã giới thiệu…</p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            readOnly
            value={referralLink}
            aria-label="Link giới thiệu"
            placeholder="Nhập mã giới thiệu của bạn bên dưới"
            className="min-h-[40px] flex-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 font-mono text-xs text-neutral-700"
          />
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!referralLink}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-40"
          >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied ? "Đã sao chép" : "Sao chép"}
          </button>
        </div>

        {!stats && !loading ? (
          <form onSubmit={handleManualCode} className="mt-3 flex flex-wrap gap-2">
            <input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Mã giới thiệu của bạn"
              className="min-h-[40px] flex-1 rounded-lg border border-neutral-200 px-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
          </form>
        ) : null}

        {error ? <p className="mt-2 text-xs text-amber-700">{error}</p> : null}
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Đơn phát sinh" value={stats?.order_count ?? 0} />
        <StatCard
          label="Hoa hồng chờ duyệt"
          value={formatVnd(stats?.pending_commission_vnd ?? 0)}
        />
        <StatCard label="Tổng hoa hồng" value={formatVnd(totalCommissionVnd)} />
      </section>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <p className="text-[11px] font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">
        {typeof value === "number" ? value.toLocaleString("vi-VN") : value}
      </p>
    </div>
  );
}
