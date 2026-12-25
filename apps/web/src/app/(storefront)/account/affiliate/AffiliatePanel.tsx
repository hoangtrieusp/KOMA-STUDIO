"use client";

import { type FormEvent, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy, Link2, ShieldCheck } from "lucide-react";
import { formatVnd } from "@/lib/format";

interface AffiliateStats {
  code?: string | null;
  status?: string;
  commission_rate_bps?: number;
  order_count?: number;
  pending_commission_vnd?: number;
  approved_commission_vnd?: number;
  paid_commission_vnd?: number;
  referral_link?: string | null;
}

/**
 * Affiliate link generator with UTM sub-ID builder (`?ref=<code>&utm_source=affiliate&utm_medium=affiliate`)
 * and transparent 30-day attribution & clawback breakdown.
 */
export function AffiliatePanel() {
  const [stats, setStats] = useState<AffiliateStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [utmContent, setUtmContent] = useState("");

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
  const referralLink = (() => {
    if (!origin) return "";
    if (!activeCode) return "";
    const qs = new URLSearchParams();
    qs.set("ref", activeCode);
    qs.set("utm_source", "affiliate");
    qs.set("utm_medium", "affiliate");
    if (utmCampaign.trim()) qs.set("utm_campaign", utmCampaign.trim());
    if (utmContent.trim()) qs.set("utm_content", utmContent.trim());
    return `${origin}/marketing?${qs.toString()}`;
  })();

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
      <section className="rounded-xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Link2 className="h-4 w-4" aria-hidden="true" />
            Trình tạo link giới thiệu gắn UTM (KOC / Affiliate)
          </h2>
          {stats?.commission_rate_bps ? (
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
              Hoa hồng: {(stats.commission_rate_bps / 100).toFixed(1)}%
            </span>
          ) : null}
        </div>

        {loading ? (
          <p className="mt-2 text-xs text-neutral-500">Đang tải mã giới thiệu…</p>
        ) : null}

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            value={utmCampaign}
            onChange={(e) => setUtmCampaign(e.target.value)}
            placeholder="Tên chiến dịch (utm_campaign, vd: review_thu_dong)"
            aria-label="Tên chiến dịch UTM"
            className="min-h-[38px] rounded-lg border border-neutral-200 px-3 text-xs focus:border-neutral-900 focus:outline-none"
          />
          <input
            value={utmContent}
            onChange={(e) => setUtmContent(e.target.value)}
            placeholder="Kênh đăng bài (utm_content, vd: tiktok_bio)"
            aria-label="Nội dung kênh UTM"
            className="min-h-[38px] rounded-lg border border-neutral-200 px-3 text-xs focus:border-neutral-900 focus:outline-none"
          />
        </div>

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
              placeholder="Mã giới thiệu của bạn (ví dụ: KOMA10)"
              className="min-h-[40px] flex-1 rounded-lg border border-neutral-200 px-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
          </form>
        ) : null}

        {error ? <p className="mt-2 text-xs text-amber-700">{error}</p> : null}
      </section>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Đơn phát sinh" value={stats?.order_count ?? 0} />
        <StatCard
          label="Hoa hồng chờ duyệt"
          value={formatVnd(stats?.pending_commission_vnd ?? 0)}
        />
        <StatCard
          label="Hoa hồng đã duyệt"
          value={formatVnd(stats?.approved_commission_vnd ?? 0)}
        />
        <StatCard
          label="Tổng hoa hồng"
          value={formatVnd(totalCommissionVnd)}
          sub={
            stats?.paid_commission_vnd
              ? `Đã chi trả: ${formatVnd(stats.paid_commission_vnd)}`
              : undefined
          }
        />
      </section>

      <section className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 text-xs text-neutral-600">
        <p className="flex items-center gap-1.5 font-semibold text-neutral-900">
          <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
          Quy tắc ghi nhận &amp; đối soát hoa hồng minh bạch
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Khung thời gian ghi nhận <strong>30 ngày (Last Non-Direct Click)</strong> — lượt click
            được khử trùng lặp theo phiên để tránh ảo hóa số liệu.
          </li>
          <li>
            Chống gian lận tự giới thiệu: đơn hàng tự đặt từ chính tài khoản đối tác không được tính
            hoa hồng.
          </li>
          <li>
            Cơ chế hoàn hủy (Clawback): hoa hồng chuyển từ <em>Chờ duyệt</em> sang{" "}
            <em>Đã duyệt</em> sau khi đơn hoàn tất qua hạn đổi trả 7 ngày, và tự động hủy nếu đơn bị
            hủy hoặc hoàn tiền.
          </li>
        </ul>
      </section>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: number | string;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4">
      <p className="text-[11px] font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-neutral-900">
        {typeof value === "number" ? value.toLocaleString("vi-VN") : value}
      </p>
      {sub ? <p className="mt-0.5 text-[11px] text-neutral-500">{sub}</p> : null}
    </div>
  );
}
