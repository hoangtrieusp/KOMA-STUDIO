"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, Users } from "lucide-react";
import { fetchFunnelV2 } from "@/lib/analytics/client";
import type { AnalyticsQueryFilters, FunnelResponseV2 } from "@/lib/analytics/contracts";
import { formatDateVi, formatInt, formatPct, formatVnd } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";
import { GrowthCharts } from "./GrowthCharts";

interface GrowthTabProps {
  filters: AnalyticsQueryFilters;
  enabled: boolean;
  validationError: string | null;
}

const SOURCE_LABELS: Record<string, string> = {
  storefront: "Website KOMA Studio",
  direct: "Truy cập trực tiếp",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  google: "Google Tìm kiếm",
  shopee: "Shopee",
};

const WAREHOUSE_DISPLAY_NAME: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Chi nhánh Quận 1",
  "HCM-TD": "Chi nhánh Thủ Đức",
  "HN-CG": "Chi nhánh Cầu Giấy",
};

function formatSourceLabel(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (SOURCE_LABELS[key]) return SOURCE_LABELS[key];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Nguồn khác";
}

function toProblemDetails(err: unknown): ProblemDetails {
  if (err instanceof AnalyticsApiError) return err.problem;
  return {
    type: "about:blank",
    title: "Lỗi kết nối",
    status: 0,
    detail: err instanceof Error ? err.message : "Không thể tải dữ liệu phễu tăng trưởng.",
    instance: "",
    code: "NETWORK_ERROR",
    request_id: "n/a",
  };
}

export function GrowthTab({ filters, enabled, validationError }: GrowthTabProps) {
  const [data, setData] = useState<FunnelResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const seqRef = useRef(0);

  const retry = useCallback(() => setReloadToken((n) => n + 1), []);

  const handleCopyCode = useCallback((code: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(code);
    }
    setCopiedCode(code);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 1800);
  }, []);

  useEffect(() => {
    if (!enabled || validationError) return;
    const controller = new AbortController();
    const seq = ++seqRef.current;

    const startTimer = window.setTimeout(() => {
      if (seq === seqRef.current && !controller.signal.aborted) {
        setIsLoading(true);
        setError(null);
      }
    }, 0);

    fetchFunnelV2(
      {
        start_date: filters.start_date,
        end_date: filters.end_date,
      },
      controller.signal,
    )
      .then((res) => {
        if (seq !== seqRef.current || controller.signal.aborted) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== seqRef.current || controller.signal.aborted || isAbortError(err)) return;
        setError(toProblemDetails(err));
      })
      .finally(() => {
        window.clearTimeout(startTimer);
        if (seq === seqRef.current && !controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      window.clearTimeout(startTimer);
      controller.abort();
    };
  }, [enabled, validationError, filters.start_date, filters.end_date, reloadToken]);

  if (error && !data) {
    return <ProblemBanner problem={error} onRetry={retry} />;
  }

  if (!data && isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-stone-200" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-stone-200" />
      </div>
    );
  }

  if (!data) return null;

  const {
    totals,
    conversion_rates,
    utm_breakdown,
    device_breakdown = [],
    utm_campaign_breakdown = [],
    affiliate_partners,
  } = data;

  const formatDeviceLabel = (device: string): string => {
    switch (device.toLowerCase()) {
      case "mobile":
        return "Di động (Mobile)";
      case "desktop":
        return "Máy tính (Desktop)";
      case "tablet":
        return "Máy tính bảng (Tablet)";
      default:
        return "Thiết bị khác";
    }
  };
  const funnelSteps = [
    { key: "product_views", label: "Xem sản phẩm", count: totals.product_views, ratePct: totals.product_views > 0 ? 100 : 0 },
    { key: "add_to_carts", label: "Thêm vào giỏ", count: totals.add_to_carts, ratePct: conversion_rates.product_to_cart_pct },
    { key: "begin_checkouts", label: "Bắt đầu thanh toán", count: totals.begin_checkouts, ratePct: conversion_rates.cart_to_checkout_pct },
    { key: "purchases", label: "Hoàn tất đơn hàng", count: totals.purchases, ratePct: conversion_rates.checkout_to_purchase_pct },
  ];
  const topCount = Math.max(funnelSteps[0]?.count ?? 0, 1);

  return (
    <div className={`space-y-6 transition-opacity ${isLoading ? "opacity-60" : "opacity-100"}`}>
      {error ? <ProblemBanner problem={error} onRetry={retry} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Lượt xem trang</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(totals.page_views)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Xem sản phẩm: {formatInt(totals.product_views)}</p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Thêm vào giỏ</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(totals.add_to_carts)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Tỷ lệ: {formatPct(conversion_rates.product_to_cart_pct)}</p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Hoàn tất đơn</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(totals.purchases)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Từ thanh toán: {formatPct(conversion_rates.checkout_to_purchase_pct)}</p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Tỷ lệ chuyển đổi tổng</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
            {formatPct(conversion_rates.overall_conversion_pct, 2)}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Kỳ {formatDateVi(filters.start_date)} – {formatDateVi(filters.end_date)}
          </p>
        </div>
      </div>

      <GrowthCharts
        totals={totals}
        conversionRates={conversion_rates}
        utmBreakdown={utm_breakdown}
        affiliatePartners={affiliate_partners}
        formatSourceLabel={formatSourceLabel}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm xl:col-span-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
            <Link2 className="h-4 w-4 text-stone-700" aria-hidden="true" />
            Phễu chuyển đổi 4 bước
          </h2>
          <ul className="mt-4 space-y-3.5">
            {funnelSteps.map((step, idx) => {
              const barPct = step.count <= 0 ? 0 : Math.max((step.count / topCount) * 100, 3);
              return (
                <li key={step.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-stone-800">
                      {idx + 1}. {step.label}
                    </span>
                    <span className="font-mono tabular-nums text-stone-600">
                      {formatInt(step.count)} ({formatPct(step.ratePct)})
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-stone-800" style={{ width: `${barPct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Users className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Đối tác tiếp thị liên kết
            </h2>
            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
              {formatInt(affiliate_partners.length)} đối tác
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs text-stone-500">
                  <th className="py-2.5 pr-3 font-medium">Đối tác / Mã</th>
                  <th className="px-3 py-2.5 text-right font-medium">Hoa hồng</th>
                  <th className="px-3 py-2.5 text-right font-medium">Đơn</th>
                  <th className="py-2.5 pl-3 text-right font-medium">Doanh thu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {affiliate_partners.map((partner) => {
                  const isCopied = copiedCode === partner.code;
                  return (
                    <tr key={partner.id} className="hover:bg-stone-50">
                      <td className="py-3 pr-3">
                        <p className="font-medium text-stone-900">{partner.display_name}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs text-stone-700">
                            {partner.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(partner.code)}
                            className="inline-flex min-h-[28px] items-center gap-1 rounded px-1.5 text-xs font-medium text-stone-700 hover:bg-stone-200/70"
                          >
                            {isCopied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                            {isCopied ? "Đã chép" : "Chép"}
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">
                        {formatPct(partner.commission_rate_bps / 100)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">
                        {formatInt(partner.orders_count ?? 0)}
                      </td>
                      <td className="py-3 pl-3 text-right font-mono font-medium tabular-nums text-stone-900">
                        {formatVnd(partner.revenue_vnd ?? 0)}
                      </td>
                    </tr>
                  );
                })}
                {affiliate_partners.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-sm text-stone-500">
                      Chưa có đối tác tiếp thị liên kết nào trong kỳ lọc.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Hiệu quả theo nguồn truy cập</h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Dữ liệu ghi nhận từ hành vi duyệt web trực tuyến (sàn TMĐT và bán tại quầy không chia sẻ lượt xem trang)
          </p>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs text-stone-500">
                <th className="py-2.5 pr-3 font-medium">Nguồn truy cập</th>
                <th className="px-3 py-2.5 text-right font-medium">Xem trang</th>
                <th className="px-3 py-2.5 text-right font-medium">Thêm giỏ</th>
                <th className="px-3 py-2.5 text-right font-medium">Tỷ lệ thêm giỏ</th>
                <th className="px-3 py-2.5 text-right font-medium">Mua hàng</th>
                <th className="py-2.5 pl-3 text-right font-medium">Tỷ lệ chuyển đổi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {utm_breakdown.map((row) => {
                const cartRatePct = row.page_views > 0 ? (row.add_to_carts / row.page_views) * 100 : 0;
                const convBarPct = Math.min(100, Math.max(4, row.conversion_rate_pct * 4));
                return (
                  <tr key={row.utm_source} className="hover:bg-stone-50">
                    <td className="py-3 pr-3 font-medium text-stone-900">{formatSourceLabel(row.utm_source)}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">{formatInt(row.page_views)}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">{formatInt(row.add_to_carts)}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-700">{formatPct(cartRatePct, 1)}</td>
                    <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-stone-900">{formatInt(row.purchases)}</td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <div className="hidden h-2 w-20 overflow-hidden rounded-full bg-stone-100 sm:block">
                          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${convBarPct}%` }} />
                        </div>
                        <span className="font-mono font-semibold tabular-nums text-emerald-700">
                          {formatPct(row.conversion_rate_pct, 2)}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {utm_breakdown.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sm text-stone-500">
                    Chưa có dữ liệu nguồn truy cập trong kỳ lọc.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm lg:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Phân bố theo Thiết bị</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Tỷ trọng lượt tương tác, số phiên và đơn mua hàng theo loại thiết bị (device_type)
            </p>
          </div>
          <div className="mt-4 space-y-3.5">
            {device_breakdown.map((row) => {
              const barPct = Math.min(100, Math.max(4, row.share_pct));
              return (
                <div key={row.device_type} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-stone-900">
                      {formatDeviceLabel(row.device_type)}
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-stone-700">
                      {formatPct(row.share_pct, 1)} · {formatInt(row.events)} lượt
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full rounded-full bg-stone-900"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span>{formatInt(row.sessions)} phiên duy nhất</span>
                    <span>{formatInt(row.purchases)} lượt mua hàng</span>
                  </div>
                </div>
              );
            })}
            {device_breakdown.length === 0 ? (
              <p className="py-6 text-center text-sm text-stone-500">
                Chưa có dữ liệu thiết bị trong kỳ lọc.
              </p>
            ) : null}
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm lg:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Hiệu quả theo Chiến dịch (UTM Campaign)
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Theo dõi lưu lượng và chuyển đổi từ từng chiến dịch tiếp thị số gắn tham số utm_campaign
            </p>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs text-stone-500">
                  <th className="py-2.5 pr-3 font-medium">Chiến dịch</th>
                  <th className="px-2 py-2.5 font-medium">Nguồn</th>
                  <th className="px-2 py-2.5 text-right font-medium">Xem trang</th>
                  <th className="px-2 py-2.5 text-right font-medium">Thêm giỏ</th>
                  <th className="px-2 py-2.5 text-right font-medium">Mua hàng</th>
                  <th className="py-2.5 pl-2 text-right font-medium">Chuyển đổi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {utm_campaign_breakdown.map((row) => (
                  <tr
                    key={`${row.utm_campaign}::${row.utm_source}`}
                    className="hover:bg-stone-50"
                  >
                    <td className="py-2.5 pr-3 font-medium text-stone-900">
                      {row.utm_campaign === "direct" ? "Truy cập trực tiếp" : row.utm_campaign}
                    </td>
                    <td className="px-2 py-2.5 text-stone-600">
                      {formatSourceLabel(row.utm_source)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums text-stone-700">
                      {formatInt(row.page_views)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums text-stone-700">
                      {formatInt(row.add_to_carts)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono font-medium tabular-nums text-stone-900">
                      {formatInt(row.purchases)}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono font-semibold tabular-nums text-emerald-700">
                      {formatPct(row.conversion_rate_pct, 2)}
                    </td>
                  </tr>
                ))}
                {utm_campaign_breakdown.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-sm text-stone-500">
                      Chưa có dữ liệu chiến dịch trong kỳ lọc.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {data.ropo_summary ? (
        <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Kết nối mua sắm trực tuyến và cửa hàng
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Theo dõi đơn đặt trực tuyến nhận tại chi nhánh và khách xem trên web rồi mua trực tiếp tại quầy trong 30 ngày
              </p>
            </div>
            <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700">
              Đa kênh trực tuyến – cửa hàng
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              <p className="text-xs font-medium text-stone-500">Đơn đặt web, nhận tại cửa hàng</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-stone-900">
                {formatInt(data.ropo_summary.bopis_orders ?? 0)}
              </p>
              <p className="mt-1 text-xs text-stone-600">
                Doanh thu: <strong>{formatVnd(data.ropo_summary.bopis_revenue_vnd ?? 0)}</strong> ·{" "}
                {formatPct(data.ropo_summary.bopis_share_of_web_pct ?? 0, 1)} tổng đơn web
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              <p className="text-xs font-medium text-stone-500">Đơn xem web rồi mua tại quầy</p>
              <p
                className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                  (data.ropo_summary.ropo_assisted_orders ?? 0) > 0
                    ? "text-emerald-700"
                    : "text-stone-500"
                }`}
              >
                {formatInt(data.ropo_summary.ropo_assisted_orders ?? 0)}
              </p>
              <p className="mt-1 text-xs text-stone-600">
                {(data.ropo_summary.ropo_assisted_orders ?? 0) > 0 ? (
                  <>
                    Doanh thu:{" "}
                    <strong>{formatVnd(data.ropo_summary.ropo_assisted_revenue_vnd ?? 0)}</strong>
                  </>
                ) : (
                  "Chưa có đơn tại quầy gắn phiên xem web trong kỳ"
                )}
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              <p className="text-xs font-medium text-stone-500">Tỷ lệ chuyển đổi sang mua tại quầy</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-stone-900">
                {formatPct(data.ropo_summary.ropo_conversion_rate_pct ?? 0, 2)}
              </p>
              <p className="mt-1 text-xs text-stone-600">
                Tính trên tổng phiên xem sản phẩm trực tuyến trong kỳ
              </p>
            </div>
          </div>

          {(data.ropo_summary.branch_breakdown?.length ?? 0) > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs text-stone-500">
                    <th className="py-2 pr-3 font-medium">Chi nhánh</th>
                    <th className="px-3 py-2 text-right font-medium">Đơn nhận tại cửa hàng</th>
                    <th className="px-3 py-2 text-right font-medium">Doanh thu nhận tại cửa hàng</th>
                    <th className="py-2 pl-3 text-right font-medium">Đơn xem web, mua tại quầy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {(data.ropo_summary.branch_breakdown ?? []).map((b) => (
                    <tr key={b.warehouse_code} className="hover:bg-stone-50">
                      <td className="py-2.5 pr-3 font-medium text-stone-900">
                        {WAREHOUSE_DISPLAY_NAME[b.warehouse_code] ?? b.warehouse_name}{" "}
                        <span className="ml-1 text-xs font-normal text-stone-500">
                          ({b.warehouse_code})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-800">
                        {formatInt(b.bopis_orders)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-800">
                        {formatVnd(b.bopis_revenue_vnd)}
                      </td>
                      <td
                        className={`py-2.5 pl-3 text-right font-mono font-semibold tabular-nums ${
                          b.ropo_assisted_orders > 0 ? "text-emerald-700" : "text-stone-400"
                        }`}
                      >
                        {formatInt(b.ropo_assisted_orders)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
