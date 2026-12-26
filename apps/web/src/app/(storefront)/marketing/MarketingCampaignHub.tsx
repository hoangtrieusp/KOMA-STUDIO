"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Flame,
  Handshake,
  Sparkles,
  Tag,
  Ticket,
} from "lucide-react";
import { formatVnd } from "@/lib/format";
import {
  captureAttributionFromUrl,
  getAttributionSnapshot,
  trackMarketingEvent,
  type AttributionSnapshot,
} from "@/lib/tracking";
import { writeStoredVoucher } from "@/lib/voucher-storage";

interface PublicVoucherItem {
  code: string;
  discount_type: string;
  discount_value: number;
  min_order_vnd: number;
  max_discount_vnd: number | null;
  start_at: string;
  end_at: string;
  usage_limit: number | null;
  used_count: number;
}

interface PublicVoucherResponse {
  server_now: string;
  items: PublicVoucherItem[];
}

const CHANNEL_LABELS: Record<string, string> = {
  facebook: "Facebook Ads",
  tiktok: "TikTok Shop / Video",
  zalo: "Zalo OA",
  zalo_oa: "Zalo OA",
  google: "Google Search",
  shopee: "Shopee",
  email: "Email Marketing",
  affiliate: "Đối tác Affiliate / KOC",
};

const DEMO_CAMPAIGNS = [
  {
    label: "Facebook Ads · Tết 2027",
    href: "/marketing?utm_source=facebook&utm_medium=paid_social&utm_campaign=tet_sale_2027&utm_content=carousel_hero",
  },
  {
    label: "TikTok · Flash Sale",
    href: "/marketing?utm_source=tiktok&utm_medium=paid_social&utm_campaign=flash_sale_thang12&utm_content=unboxing_koc",
  },
  {
    label: "Zalo OA · Khách VIP",
    href: "/marketing?utm_source=zalo_oa&utm_medium=messaging&utm_campaign=vip_voucher_2026&utm_content=broadcast_12",
  },
  {
    label: "Affiliate KOC · ?ref=KOMA10",
    href: "/marketing?ref=KOMA10&utm_source=affiliate&utm_medium=affiliate&utm_campaign=koc_review_thu_dong",
  },
] as const;

function formatChannelName(source?: string): string {
  if (!source) return "Truy cập trực tiếp";
  const key = source.trim().toLowerCase();
  return CHANNEL_LABELS[key] ?? source;
}

function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return "Đã kết thúc";
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days} ngày ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function formatDiscountHeadline(v: PublicVoucherItem): string {
  if (v.discount_type.toUpperCase() === "PERCENT") {
    return `Giảm ${v.discount_value}%`;
  }
  return `Giảm ${formatVnd(v.discount_value)}`;
}

export function MarketingCampaignHub() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();

  const [snapshot, setSnapshot] = useState<AttributionSnapshot>({
    firstTouch: null,
    lastTouch: null,
  });
  const [vouchers, setVouchers] = useState<PublicVoucherItem[]>([]);
  const [loadingVouchers, setLoadingVouchers] = useState(true);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (searchStr) {
      captureAttributionFromUrl(`?${searchStr}`);
    }
    const timer = window.setTimeout(() => {
      setSnapshot(getAttributionSnapshot());
    }, 0);
    return () => window.clearTimeout(timer);
  }, [searchStr]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/backend/api/v1/orders/vouchers/public", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<PublicVoucherResponse>) : null))
      .then((data) => {
        if (!data) return;
        setVouchers(Array.isArray(data.items) ? data.items : []);
        const serverTs = Date.parse(data.server_now);
        if (!Number.isNaN(serverTs)) {
          setServerOffsetMs(serverTs - Date.now());
        }
      })
      .catch(() => {
        // Non-blocking: show empty state gracefully if backend is unavailable
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingVouchers(false);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (vouchers.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [vouchers.length]);

  const syncedNowMs = nowMs + serverOffsetMs;
  const activeTouch = snapshot.lastTouch;

  const activeSourceLabel = useMemo(
    () => formatChannelName(activeTouch?.utm_source),
    [activeTouch?.utm_source],
  );

  async function handleCopyVoucher(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // Ignore clipboard denial
    }
    void trackMarketingEvent({
      event_type: "click",
      source_surface: "marketing_hub",
    });
  }

  function handleSaveAndShop(v: PublicVoucherItem) {
    writeStoredVoucher({
      code: v.code,
      discount_vnd: v.discount_type.toUpperCase() === "FIXED" ? v.discount_value : 0,
    });
    void trackMarketingEvent({
      event_type: "click",
      source_surface: "marketing_hub",
    });
    router.push("/products");
  }

  const hasActiveCampaign = Boolean(
    activeTouch?.utm_source || activeTouch?.utm_campaign || activeTouch?.ref_code,
  );

  return (
    <div className="space-y-8">
      {/* 1. Shopper-first Promotional Hero */}
      <section className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-900 via-stone-900 to-teal-950 p-6 text-stone-50 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-500/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-teal-200 uppercase">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Ưu đãi thành viên &amp; Flash Sale
            </span>
            <h2 className="mt-3 text-xl font-bold tracking-tight sm:text-2xl">
              {activeTouch?.utm_campaign
                ? `Ưu đãi dành riêng từ chiến dịch ${activeTouch.utm_campaign}`
                : "Ưu đãi độc quyền & Miễn phí giao hàng toàn quốc"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-300">
              Áp dụng mã giảm trực tiếp tại giỏ hàng — miễn phí vận chuyển đơn từ 500.000₫, nhận
              hàng nhanh tại cửa hàng TP.HCM &amp; Hà Nội và đổi trả miễn phí trong 14 ngày.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/products"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-white px-4 text-sm font-semibold text-stone-900 transition-colors hover:bg-stone-100"
            >
              <span>Khám phá bộ sưu tập</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/account/affiliate"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 text-xs font-medium text-stone-100 transition-colors hover:bg-white/20"
            >
              <Handshake className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
              <span>Đối tác KOC / Affiliate</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Real DB-Backed Flash Sale & Public Vouchers */}
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
              <Flame className="h-5 w-5 text-rose-600" aria-hidden="true" />
              Flash Sale &amp; Kho Mã Giảm Giá Đang Mở
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Chọn mã để áp dụng nhanh ở bước thanh toán — số lượng có hạn theo từng chương trình.
            </p>
          </div>
        </div>

        {loadingVouchers ? (
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-40 animate-pulse rounded-xl border border-stone-200 bg-stone-50"
              />
            ))}
          </div>
        ) : vouchers.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-stone-300 bg-stone-50/70 p-6 text-center text-sm text-stone-600">
            <Ticket className="mx-auto h-6 w-6 text-stone-400" aria-hidden="true" />
            <p className="mt-2 font-medium text-stone-800">
              Hiện chưa có đợt Flash Sale công khai nào đang diễn ra.
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Đăng ký nhận bản tin bên dưới để nhận mã ưu đãi sớm nhất khi mở bán.
            </p>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {vouchers.map((v) => {
              const endTs = Date.parse(v.end_at);
              const remainingMs = Number.isNaN(endTs) ? 0 : Math.max(0, endTs - syncedNowMs);
              const limit = v.usage_limit ?? 0;
              const claimedPct =
                limit > 0 ? Math.min(100, Math.round((v.used_count / limit) * 100)) : null;
              const isCopied = copiedCode === v.code;

              return (
                <article
                  key={v.code}
                  className="flex flex-col justify-between rounded-xl border border-stone-200 bg-stone-50/50 p-4 transition-colors hover:border-stone-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex rounded-md bg-stone-900 px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-white">
                          {v.code}
                        </span>
                        <p className="mt-2.5 text-lg font-bold text-stone-900">
                          {formatDiscountHeadline(v)}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-rose-700">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatCountdown(remainingMs)}
                      </span>
                    </div>

                    <p className="mt-1.5 text-xs font-medium text-stone-700">
                      {v.min_order_vnd > 0
                        ? `Đơn tối thiểu ${formatVnd(v.min_order_vnd)}`
                        : "Áp dụng cho mọi đơn hàng"}
                      {v.max_discount_vnd ? ` · Giảm tối đa ${formatVnd(v.max_discount_vnd)}` : ""}
                    </p>
                    <p className="mt-1 text-[11px] text-stone-500">
                      Áp dụng 1 mã/đơn · Không cộng dồn mã khác
                    </p>

                    {claimedPct !== null ? (
                      <div className="mt-3">
                        <div className="flex items-center justify-between text-[11px] text-stone-500">
                          <span>Đã sử dụng {v.used_count}/{limit} lượt</span>
                          <span className="font-mono font-semibold tabular-nums text-stone-700">
                            {claimedPct}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                          <div
                            className="h-full rounded-full bg-teal-600 transition-all"
                            style={{ width: `${Math.max(4, claimedPct)}%` }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyVoucher(v.code)}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-800 hover:bg-stone-100"
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isCopied ? "Đã chép" : "Sao chép"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveAndShop(v)}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-stone-900 px-2.5 text-xs font-medium text-white hover:bg-stone-700"
                    >
                      <span>Dùng ngay</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Collapsible UTM & Affiliate Attribution Inspector (for partner links & QA) */}
      <details
        open={hasActiveCampaign}
        className="rounded-2xl border border-stone-200 bg-stone-50/70 px-5 py-3.5 text-xs text-stone-700"
      >
        <summary className="cursor-pointer select-none font-medium text-stone-600 hover:text-stone-900">
          Thông tin nguồn truy cập &amp; kiểm thử liên kết chiến dịch (UTM / Affiliate)
        </summary>
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-medium text-stone-500">
              Nguồn truy cập hiện tại (30 ngày)
            </p>
            <p className="mt-1 font-semibold text-stone-900">{activeSourceLabel}</p>
            {activeTouch?.utm_medium ? (
              <p className="mt-0.5 text-[11px] text-stone-500">Kênh: {activeTouch.utm_medium}</p>
            ) : null}
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-500">Chiến dịch / Nội dung</p>
            <p className="mt-1 font-mono text-stone-900">
              {activeTouch?.utm_campaign || "Chưa gắn UTM"}
            </p>
            {activeTouch?.utm_content ? (
              <p className="mt-0.5 font-mono text-[11px] text-stone-500">
                {activeTouch.utm_content}
              </p>
            ) : null}
          </div>
          <div>
            <p className="text-[11px] font-medium text-stone-500">Mã giới thiệu Affiliate</p>
            <p className="mt-1 font-mono text-teal-700">
              {activeTouch?.ref_code ? `?ref=${activeTouch.ref_code}` : "Không có"}
            </p>
            {snapshot.firstTouch?.utm_source &&
            snapshot.firstTouch.utm_source !== activeTouch?.utm_source ? (
              <p className="mt-0.5 text-[11px] text-stone-500">
                First-Touch: {formatChannelName(snapshot.firstTouch.utm_source)}
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-stone-500">Thử nhanh liên kết:</span>
          {DEMO_CAMPAIGNS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-stone-300 bg-white px-3 text-[11px] font-medium text-stone-700 transition-colors hover:border-stone-400 hover:bg-stone-100"
            >
              <Tag className="h-3 w-3 text-teal-700" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      </details>
    </div>
  );
}
