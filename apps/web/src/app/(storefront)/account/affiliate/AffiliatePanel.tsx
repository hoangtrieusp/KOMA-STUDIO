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

      {(() => {
        const MIN_PAYOUT_VND = 200_000;
        const PIT_THRESHOLD_VND = 2_000_000;
        const approvedVnd = stats?.approved_commission_vnd ?? 0;
        const eligibleForPayout = approvedVnd >= MIN_PAYOUT_VND;
        const shortfallVnd = Math.max(0, MIN_PAYOUT_VND - approvedVnd);
        const pitWithholdingVnd =
          approvedVnd >= PIT_THRESHOLD_VND ? Math.round(approvedVnd * 0.1) : 0;
        const netPayoutVnd = Math.max(0, approvedVnd - pitWithholdingVnd);

        return (
          <section className="rounded-xl border border-neutral-200 bg-white p-4 text-xs text-neutral-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-neutral-900">
                Tạm tính chi trả, hạn mức rút &amp; Thuế TNCN (TT 111/2013/TT-BTC)
              </p>
              <span
                className={
                  eligibleForPayout
                    ? "rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800"
                    : "rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800"
                }
              >
                {eligibleForPayout
                  ? "Đủ hạn mức rút (≥ 200.000 ₫)"
                  : `Còn thiếu ${formatVnd(shortfallVnd)} để đạt hạn mức rút`}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                <p className="text-[11px] text-neutral-500">Hạn mức rút tối thiểu</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-neutral-900">
                  {formatVnd(MIN_PAYOUT_VND)}
                </p>
                <p className="mt-0.5 text-[11px] text-neutral-500">Đối soát định kỳ ngày 15 hằng tháng</p>
              </div>
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                <p className="text-[11px] text-neutral-500">Thuế TNCN khấu trừ (10% từ 2tr)</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-neutral-900">
                  {formatVnd(pitWithholdingVnd)}
                </p>
                <p className="mt-0.5 text-[11px] text-neutral-500">
                  {approvedVnd >= PIT_THRESHOLD_VND
                    ? "Áp dụng khấu trừ 10% (≥ 2.000.000 ₫/lần)"
                    : "Chưa đến ngưỡng khấu trừ 2.000.000 ₫/lần"}
                </p>
              </div>
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                <p className="text-[11px] text-neutral-500">Thực nhận dự kiến</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-teal-800">
                  {formatVnd(netPayoutVnd)}
                </p>
                <p className="mt-0.5 text-[11px] text-neutral-500">Chuyển khoản ngân hàng chính chủ</p>
              </div>
            </div>
          </section>
        );
      })()}

      <section className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 text-xs text-neutral-600">
        <p className="flex items-center gap-1.5 font-semibold text-neutral-900">
          <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
          Quy tắc ghi nhận, KYC &amp; nghĩa vụ thuế minh bạch
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Khung thời gian ghi nhận <strong>30 ngày (Last Non-Direct Click)</strong> — lượt click
            được khử trùng lặp theo phiên; hoa hồng tính trên <strong>giá trị tiền hàng thực thanh toán</strong>{" "}
            (đã trừ mã giảm giá, không gồm phí vận chuyển và thuế GTGT).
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
          <li>
            <strong>Thuế TNCN &amp; Hạn mức rút:</strong> Hạn mức rút tối thiểu{" "}
            <strong>200.000 ₫</strong>. Theo <em>Điều 25 Thông tư 111/2013/TT-BTC</em>, KOMA STUDIO
            khấu trừ <strong>10% thuế TNCN</strong> tại nguồn cho mỗi lần chi trả từ{" "}
            <strong>2.000.000 ₫ trở lên</strong> đối với cá nhân (không hỗ trợ tách nhỏ giao dịch để
            tránh khấu trừ) và cấp chứng từ khấu trừ thuế điện tử cuối năm.
          </li>
          <li>
            <strong>Xác minh danh tính (KYC) &amp; Hóa đơn:</strong> Đối tác cá nhân cần hoàn tất
            KYC (<strong>CCCD/CMND</strong>, <strong>Mã số thuế cá nhân</strong> và{" "}
            <strong>tài khoản ngân hàng chính chủ</strong>) trước khi nhận chi trả đầu tiên. Đối tác
            doanh nghiệp/agency cần xuất <strong>hóa đơn GTGT hợp lệ</strong> theo Luật 67/2025/QH15.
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
