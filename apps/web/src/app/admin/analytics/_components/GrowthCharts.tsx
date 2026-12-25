"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import type {
  AffiliatePartnerItemV2,
  FunnelResponseV2,
  UtmBreakdownItemV2,
} from "@/lib/analytics/contracts";
import { formatInt, formatPct, formatVnd } from "@/lib/analytics/format";

interface GrowthChartsProps {
  totals: FunnelResponseV2["totals"];
  conversionRates: FunnelResponseV2["conversion_rates"];
  utmBreakdown: UtmBreakdownItemV2[];
  affiliatePartners: AffiliatePartnerItemV2[];
  formatSourceLabel: (raw: string) => string;
}

// CVD-safe & WCAG 2.2 AA contrast-verified palette (aligned with RiskCharts/OverviewCharts)
const COLOR_TRAFFIC_PRIMARY = "#1d4ed8"; // blue-700
const COLOR_TRAFFIC_MUTED = "#94a3b8"; // slate-400
const COLOR_AFFILIATE = "#0f766e"; // teal-700
const FUNNEL_COLORS = ["#1e3a8a", "#1d4ed8", "#0f766e", "#047857"] as const;

interface SourceChartDatum {
  utm_source: string;
  label: string;
  purchases: number;
  page_views: number;
  add_to_carts: number;
  conversion_rate_pct: number;
}

interface FunnelChartDatum {
  step: string;
  count: number;
  rate_pct: number;
  color: string;
}

interface AffiliateChartDatum {
  code: string;
  display_name: string;
  revenue_vnd: number;
  orders_count: number;
  commission_rate_pct: number;
}

function truncateLabel(text: string, maxLen = 22): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function TrafficTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as SourceChartDatum | undefined;
  if (!row) return null;
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-stone-900">{row.label}</p>
      <p className="mt-1 text-stone-600">
        Đơn hoàn tất: <strong className="font-mono text-stone-900">{formatInt(row.purchases)}</strong>
      </p>
      <p className="text-stone-600">
        Xem trang: <span className="font-mono text-stone-800">{formatInt(row.page_views)}</span> · Thêm giỏ:{" "}
        <span className="font-mono text-stone-800">{formatInt(row.add_to_carts)}</span>
      </p>
      <p className="text-emerald-700">
        Tỷ lệ chuyển đổi: <strong className="font-mono">{formatPct(row.conversion_rate_pct, 2)}</strong>
      </p>
    </div>
  );
}

function FunnelTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as FunnelChartDatum | undefined;
  if (!row) return null;
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-stone-900">{row.step}</p>
      <p className="mt-1 text-stone-600">
        Số lượt: <strong className="font-mono text-stone-900">{formatInt(row.count)}</strong>
      </p>
      <p className="text-stone-600">
        Tỷ lệ chuyển tiếp: <strong className="font-mono text-stone-900">{formatPct(row.rate_pct, 1)}</strong>
      </p>
    </div>
  );
}

function AffiliateTooltip(props: TooltipContentProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as AffiliateChartDatum | undefined;
  if (!row) return null;
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-stone-900">
        {row.display_name} ({row.code})
      </p>
      <p className="mt-1 text-stone-600">
        Doanh thu: <strong className="font-mono text-stone-900">{formatVnd(row.revenue_vnd)}</strong>
      </p>
      <p className="text-stone-600">
        Số đơn: <strong className="font-mono text-stone-900">{formatInt(row.orders_count)}</strong> · Hoa hồng:{" "}
        <span className="font-mono text-stone-800">{formatPct(row.commission_rate_pct, 1)}</span>
      </p>
    </div>
  );
}

export function GrowthCharts({
  totals,
  conversionRates,
  utmBreakdown,
  affiliatePartners,
  formatSourceLabel,
}: GrowthChartsProps) {
  const topSources = useMemo<SourceChartDatum[]>(() => {
    return [...utmBreakdown]
      .sort((a, b) => b.purchases - a.purchases || b.page_views - a.page_views)
      .slice(0, 8)
      .map((row) => ({
        utm_source: row.utm_source,
        label: truncateLabel(formatSourceLabel(row.utm_source)),
        purchases: row.purchases,
        page_views: row.page_views,
        add_to_carts: row.add_to_carts,
        conversion_rate_pct: row.conversion_rate_pct,
      }));
  }, [utmBreakdown, formatSourceLabel]);

  const funnelData = useMemo<FunnelChartDatum[]>(
    () => [
      {
        step: "1. Xem sản phẩm",
        count: totals.product_views,
        rate_pct: totals.product_views > 0 ? 100 : 0,
        color: FUNNEL_COLORS[0],
      },
      {
        step: "2. Thêm vào giỏ",
        count: totals.add_to_carts,
        rate_pct: conversionRates.product_to_cart_pct,
        color: FUNNEL_COLORS[1],
      },
      {
        step: "3. Thanh toán",
        count: totals.begin_checkouts,
        rate_pct: conversionRates.cart_to_checkout_pct,
        color: FUNNEL_COLORS[2],
      },
      {
        step: "4. Hoàn tất đơn",
        count: totals.purchases,
        rate_pct: conversionRates.checkout_to_purchase_pct,
        color: FUNNEL_COLORS[3],
      },
    ],
    [totals, conversionRates],
  );

  const affiliateData = useMemo<AffiliateChartDatum[]>(() => {
    return [...affiliatePartners]
      .sort((a, b) => (b.revenue_vnd ?? 0) - (a.revenue_vnd ?? 0) || (b.orders_count ?? 0) - (a.orders_count ?? 0))
      .slice(0, 6)
      .map((p) => ({
        code: p.code,
        display_name: truncateLabel(p.display_name, 18),
        revenue_vnd: p.revenue_vnd ?? 0,
        orders_count: p.orders_count ?? 0,
        commission_rate_pct: p.commission_rate_bps / 100,
      }));
  }, [affiliatePartners]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Nguồn Traffic tạo đơn hàng nhiều nhất
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Xếp hạng theo số đơn hoàn tất (Last Non-Direct Click, 30 ngày) — dữ liệu đơn hàng PostgreSQL là nguồn chuẩn đối soát
            </p>
          </div>
          {topSources.length === 0 ? (
            <p className="mt-6 text-sm text-stone-500">Chưa có dữ liệu nguồn truy cập trong kỳ lọc.</p>
          ) : (
            <div className="mt-3 w-full min-w-0" style={{ touchAction: "pan-y" }}>
              <BarChart
                responsive
                layout="vertical"
                data={topSources}
                margin={{ top: 6, right: 20, left: 4, bottom: 6 }}
                style={{ width: "100%", height: Math.max(220, topSources.length * 42) }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, "auto"]}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#57534e" }}
                  tickLine={false}
                  axisLine={{ stroke: "#e7e5e4" }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={142}
                  tick={{ fontSize: 11, fill: "#292524" }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={TrafficTooltip} cursor={{ fill: "#f5f5f4" }} />
                <Bar dataKey="purchases" name="Đơn hoàn tất" radius={[0, 6, 6, 0]} maxBarSize={26}>
                  {topSources.map((entry, idx) => (
                    <Cell
                      key={entry.utm_source}
                      fill={idx === 0 && entry.purchases > 0 ? COLOR_TRAFFIC_PRIMARY : COLOR_TRAFFIC_MUTED}
                    />
                  ))}
                </Bar>
              </BarChart>
            </div>
          )}
        </section>

        <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm xl:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Biểu đồ Phễu chuyển đổi</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Số lượt tương tác ở từng bước từ xem sản phẩm đến hoàn tất đơn
            </p>
          </div>
          <div className="mt-3 w-full min-w-0" style={{ touchAction: "pan-y" }}>
            <BarChart
              responsive
              layout="vertical"
              data={funnelData}
              margin={{ top: 6, right: 20, left: 4, bottom: 6 }}
              style={{ width: "100%", height: 220 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
              <XAxis
                type="number"
                domain={[0, "auto"]}
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "#57534e" }}
                tickLine={false}
                axisLine={{ stroke: "#e7e5e4" }}
              />
              <YAxis
                type="category"
                dataKey="step"
                width={122}
                tick={{ fontSize: 11, fill: "#292524" }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip content={FunnelTooltip} cursor={{ fill: "#f5f5f4" }} />
              <Bar dataKey="count" name="Số lượt" radius={[0, 6, 6, 0]} maxBarSize={28}>
                {funnelData.map((entry) => (
                  <Cell key={entry.step} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </div>
        </section>
      </div>

      {affiliateData.length > 0 ? (
        <section className="min-w-0 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Bảng xếp hạng Đối tác Affiliate / KOC theo doanh thu
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              So sánh doanh thu đóng góp (VND) của các mã giới thiệu trong kỳ lọc hiện tại
            </p>
          </div>
          <div className="mt-3 w-full min-w-0" style={{ touchAction: "pan-y" }}>
            <BarChart
              responsive
              layout="vertical"
              data={affiliateData}
              margin={{ top: 6, right: 24, left: 4, bottom: 6 }}
              style={{ width: "100%", height: Math.max(190, affiliateData.length * 40) }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
              <XAxis
                type="number"
                domain={[0, "auto"]}
                tick={{ fontSize: 11, fill: "#57534e" }}
                tickLine={false}
                axisLine={{ stroke: "#e7e5e4" }}
                tickFormatter={(v: number) =>
                  v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}tr` : v >= 1_000 ? `${Math.round(v / 1_000)}k` : `${v}`
                }
              />
              <YAxis
                type="category"
                dataKey="display_name"
                width={136}
                tick={{ fontSize: 11, fill: "#292524" }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip content={AffiliateTooltip} cursor={{ fill: "#f5f5f4" }} />
              <Bar dataKey="revenue_vnd" name="Doanh thu (VND)" fill={COLOR_AFFILIATE} radius={[0, 6, 6, 0]} maxBarSize={24} />
            </BarChart>
          </div>
        </section>
      ) : null}
    </div>
  );
}
