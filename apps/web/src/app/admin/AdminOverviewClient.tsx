"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSearch,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShoppingBag,
  Store,
  Tag,
  TrendingDown,
  TrendingUp,
  Truck,
} from "lucide-react";

type PeriodDays = 1 | 7 | 30;

interface DashboardKpis {
  net_revenue_vnd: number;
  prev_net_revenue_vnd: number;
  revenue_delta_pct: number | null;
  orders_count: number;
  prev_orders_count: number;
  orders_delta_pct: number | null;
  aov_vnd: number;
  returns_count: number;
  return_rate_pct: number;
  active_vouchers_count: number;
}

interface DashboardTodoCounts {
  pending_orders: number;
  pending_returns: number;
  low_stock_skus: number;
  draft_transfers: number;
  open_fraud_alerts: number;
  high_qc_alerts: number;
}

interface DashboardChannelItem {
  channel: string;
  orders_count: number;
  net_revenue_vnd: number;
  share_pct: number;
}

interface DashboardRecentOrderItem {
  id: string;
  order_code: string;
  customer_name: string;
  channel: string;
  warehouse_code: string;
  total_vnd: number;
  status: string;
  payment_status: string;
  created_at: string;
}

interface DashboardLowStockItem {
  sku: string;
  product_name: string;
  color: string | null;
  size: string | null;
  warehouse_code: string;
  warehouse_name: string;
  available_qty: number;
}

interface DashboardSummary {
  days: number;
  warehouse_scope: string | null;
  kpis: DashboardKpis;
  todo: DashboardTodoCounts;
  channels: DashboardChannelItem[];
  recent_orders: DashboardRecentOrderItem[];
  low_stock_items: DashboardLowStockItem[];
  generated_at: string;
}

const PERIOD_OPTIONS: Array<{ days: PeriodDays; label: string; compareLabel: string }> = [
  { days: 1, label: "Hôm nay", compareLabel: "so với hôm qua" },
  { days: 7, label: "7 ngày", compareLabel: "so với 7 ngày trước" },
  { days: 30, label: "30 ngày", compareLabel: "so với 30 ngày trước" },
];

const CHANNEL_META: Record<string, { label: string; barCls: string }> = {
  WEB: { label: "Website", barCls: "bg-stone-900" },
  POS: { label: "Tại cửa hàng (POS)", barCls: "bg-emerald-600" },
  SHOPEE: { label: "Shopee", barCls: "bg-orange-500" },
  TIKTOK: { label: "TikTok Shop", barCls: "bg-sky-600" },
};

const ORDER_STATUS_META: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "Nháp", cls: "border-stone-200 bg-stone-100 text-stone-700" },
  PENDING_PAYMENT: { label: "Chờ thanh toán", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  CONFIRMED: { label: "Đã xác nhận", cls: "border-sky-200 bg-sky-50 text-sky-800" },
  PACKING: { label: "Đang đóng gói", cls: "border-indigo-200 bg-indigo-50 text-indigo-800" },
  READY_FOR_PICKUP: { label: "Sẵn sàng lấy", cls: "border-cyan-200 bg-cyan-50 text-cyan-800" },
  SHIPPING: { label: "Đang giao", cls: "border-violet-200 bg-violet-50 text-violet-800" },
  DELIVERED: { label: "Đã giao", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  COMPLETED: { label: "Hoàn thành", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  RETURN_REQUESTED: { label: "Yêu cầu trả", cls: "border-rose-200 bg-rose-50 text-rose-800" },
  RETURNED: { label: "Đã hoàn trả", cls: "border-rose-200 bg-rose-50 text-rose-800" },
  CANCELLED: { label: "Đã hủy", cls: "border-stone-200 bg-stone-100 text-stone-500" },
};

const WAREHOUSE_LABELS: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Chi nhánh Quận 1",
  "HCM-TD": "Chi nhánh Thủ Đức",
  "HN-CG": "Chi nhánh Cầu Giấy",
};

const MODULE_DIRECTORY = [
  {
    href: "/admin/orders",
    title: "Đơn hàng & Đổi trả",
    desc: "Xác nhận đơn COD, giao vận, hóa đơn và duyệt hoàn trả.",
    icon: ShoppingBag,
  },
  {
    href: "/admin/products",
    title: "Danh mục sản phẩm",
    desc: "Quản lý mẫu mã, biến thể SKU, giá bán và giá vốn.",
    icon: Package,
  },
  {
    href: "/admin/inventory",
    title: "Tồn kho đa chi nhánh",
    desc: "Theo dõi tồn khả dụng, điều chuyển kho và kiểm kê.",
    icon: Boxes,
  },
  {
    href: "/admin/marketplace",
    title: "Sàn thương mại điện tử",
    desc: "Đối soát Shopee, TikTok Shop, xuất sản phẩm và đồng bộ đơn.",
    icon: Store,
  },
  {
    href: "/admin/analytics",
    title: "Báo cáo kinh doanh",
    desc: "Doanh thu đa kênh, dự báo nhập hàng 28 ngày và tồn chậm.",
    icon: BarChart3,
  },
  {
    href: "/admin/marketing",
    title: "Khuyến mãi & Đối tác",
    desc: "Quản lý mã giảm giá, đối tác tiếp thị và chăm sóc sau mua.",
    icon: Tag,
  },
  {
    href: "/admin/fraud",
    title: "Kiểm soát rủi ro",
    desc: "Rà soát cảnh báo đơn hàng, thanh toán và ưu đãi bất thường.",
    icon: ShieldAlert,
  },
  {
    href: "/admin/qc",
    title: "Kiểm soát chất lượng",
    desc: "Theo dõi phản hồi về kích cỡ, chất liệu để kịp thời cải thiện.",
    icon: ClipboardCheck,
  },
  {
    href: "/admin/audit",
    title: "Lịch sử thao tác",
    desc: "Tra cứu lịch sử thay đổi đơn hàng, tồn kho, giá bán và đối soát nội bộ.",
    icon: FileSearch,
  },
] as const;

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")} ₫`;
}

function formatShortTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

function DeltaBadge({ delta, compareLabel }: { delta: number | null; compareLabel: string }) {
  if (delta === null) {
    return <span className="text-[11px] text-stone-500">Chưa có dữ liệu kỳ trước</span>;
  }
  const positive = delta >= 0;
  const Icon = positive ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${
        positive ? "text-emerald-700" : "text-rose-700"
      }`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {positive ? `+${delta}%` : `${delta}%`} {compareLabel}
    </span>
  );
}

export function AdminOverviewClient() {
  const [days, setDays] = useState<PeriodDays>(7);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/backend/api/v1/admin/dashboard-summary?days=${days}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("Không thể tải số liệu tổng quan. Vui lòng thử lại.");
        }
        return (await res.json()) as DashboardSummary;
      })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error && err.message
              ? err.message
              : "Không thể kết nối máy chủ.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [days, reloadKey]);

  const handleSelectPeriod = useCallback((nextDays: PeriodDays) => {
    setRefreshing(true);
    setError(null);
    setDays(nextDays);
  }, []);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    setError(null);
    setReloadKey((k) => k + 1);
  }, []);

  const activePeriod = PERIOD_OPTIONS.find((p) => p.days === days) ?? PERIOD_OPTIONS[1];
  const scopeLabel = data?.warehouse_scope
    ? WAREHOUSE_LABELS[data.warehouse_scope] ?? data.warehouse_scope
    : "Toàn hệ thống (4 kho & chi nhánh)";

  const todoItems = data
    ? [
        {
          label: "Đơn chờ xử lý",
          count: data.todo.pending_orders,
          href: "/admin/orders",
          icon: ShoppingBag,
          urgent: data.todo.pending_orders > 0,
        },
        {
          label: "Đổi trả chờ duyệt",
          count: data.todo.pending_returns,
          href: "/admin/orders",
          icon: RotateCcw,
          urgent: data.todo.pending_returns > 0,
        },
        {
          label: "SKU sắp hết (< 5)",
          count: data.todo.low_stock_skus,
          href: "/admin/inventory",
          icon: AlertTriangle,
          urgent: data.todo.low_stock_skus > 0,
        },
        {
          label: "Phiếu chuyển nháp",
          count: data.todo.draft_transfers,
          href: "/admin/inventory",
          icon: Truck,
          urgent: data.todo.draft_transfers > 0,
        },
        {
          label: "Cảnh báo rủi ro",
          count: data.todo.open_fraud_alerts,
          href: "/admin/fraud",
          icon: ShieldAlert,
          urgent: data.todo.open_fraud_alerts > 0,
        },
        {
          label: "Cảnh báo chất lượng",
          count: data.todo.high_qc_alerts,
          href: "/admin/qc",
          icon: ClipboardCheck,
          urgent: data.todo.high_qc_alerts > 0,
        },
      ]
    : [];

  const totalPendingTasks = todoItems.reduce((acc, item) => acc + item.count, 0);

  return (
    <main className="min-h-screen bg-stone-50 px-4 py-6 text-stone-900 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header + Period Controls */}
        <header className="flex flex-col gap-4 border-b border-stone-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
              KOMA STUDIO · {scopeLabel}
            </p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Tổng quan vận hành</h1>
            <p className="text-xs text-stone-600 sm:text-sm">
              Theo dõi việc cần xử lý ngay, doanh thu đa kênh và tình trạng tồn kho theo thời gian
              thực.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Chọn khoảng thời gian"
              className="inline-flex rounded-xl border border-stone-200 bg-white p-1"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => handleSelectPeriod(opt.days)}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors ${
                    days === opt.days
                      ? "bg-stone-900 text-white"
                      : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing || loading}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Làm mới
            </button>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={handleRefresh}
              className="min-h-[36px] rounded-lg border border-rose-300 bg-white px-3 font-medium text-rose-800 hover:bg-rose-100"
            >
              Thử lại
            </button>
          </div>
        )}

        {/* Section 1: Actionable To-Do Queue */}
        <section aria-labelledby="todo-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="todo-heading" className="text-sm font-semibold text-stone-900">
                Việc cần xử lý ngay
              </h2>
              <p className="text-xs text-stone-500">
                Bấm vào từng mục để mở thẳng màn hình xử lý tương ứng.
              </p>
            </div>
            {data && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums ${
                  totalPendingTasks > 0
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800"
                }`}
              >
                {totalPendingTasks > 0 ? (
                  <>
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {totalPendingTasks} đầu việc đang chờ
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Không có tồn đọng khẩn cấp
                  </>
                )}
              </span>
            )}
          </div>

          {loading && !data ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-24 animate-pulse rounded-2xl border border-stone-200 bg-white"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {todoItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className={`group flex min-h-[96px] flex-col justify-between rounded-2xl border p-3.5 transition ${
                      item.urgent
                        ? "border-amber-200 bg-white hover:border-amber-500 hover:shadow-sm"
                        : "border-stone-200 bg-white hover:border-stone-900 hover:shadow-sm"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                          item.urgent
                            ? "bg-amber-100 text-amber-800"
                            : "bg-stone-100 text-stone-600"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 text-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-stone-900"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-2">
                      <p
                        className={`text-xl font-bold tabular-nums ${
                          item.urgent ? "text-amber-900" : "text-stone-900"
                        }`}
                      >
                        {item.count.toLocaleString("vi-VN")}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-stone-600">{item.label}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Core Business KPIs */}
        <section aria-labelledby="kpi-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="kpi-heading" className="text-sm font-semibold text-stone-900">
              Hiệu quả kinh doanh ({activePeriod.label.toLowerCase()})
            </h2>
            {data?.generated_at && (
              <span className="text-[11px] text-stone-500">
                Cập nhật lúc {formatShortTime(data.generated_at)}
              </span>
            )}
          </div>

          {loading && !data ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-28 animate-pulse rounded-2xl border border-stone-200 bg-white"
                />
              ))}
            </div>
          ) : data ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Doanh thu thuần</p>
                <p className="mt-1.5 text-2xl font-bold tracking-tight text-stone-900 tabular-nums">
                  {formatVnd(data.kpis.net_revenue_vnd)}
                </p>
                <div className="mt-2">
                  <DeltaBadge
                    delta={data.kpis.revenue_delta_pct}
                    compareLabel={activePeriod.compareLabel}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Đơn hàng hợp lệ</p>
                <p className="mt-1.5 text-2xl font-bold tracking-tight text-stone-900 tabular-nums">
                  {data.kpis.orders_count.toLocaleString("vi-VN")}
                </p>
                <div className="mt-2">
                  <DeltaBadge
                    delta={data.kpis.orders_delta_pct}
                    compareLabel={activePeriod.compareLabel}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Giá trị đơn trung bình</p>
                <p className="mt-1.5 text-2xl font-bold tracking-tight text-stone-900 tabular-nums">
                  {formatVnd(data.kpis.aov_vnd)}
                </p>
                <p className="mt-2 text-[11px] text-stone-500">
                  Không tính đơn đã hủy trong kỳ
                </p>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="text-xs font-medium text-stone-500">Đổi trả & Ưu đãi</p>
                <p className="mt-1.5 text-2xl font-bold tracking-tight text-stone-900 tabular-nums">
                  {data.kpis.returns_count}{" "}
                  <span className="text-sm font-medium text-stone-500">
                    ({data.kpis.return_rate_pct}%)
                  </span>
                </p>
                <p className="mt-2 text-[11px] text-stone-600 tabular-nums">
                  {data.kpis.active_vouchers_count} mã giảm giá đang hoạt động
                </p>
              </div>
            </div>
          ) : null}
        </section>

        {/* Section 3: Live Operations Grid (Recent Orders + Channel Share & Low Stock) */}
        {data && (
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Recent Orders */}
            <div className="flex flex-col rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-7">
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">Đơn hàng mới nhất</h2>
                  <p className="text-xs text-stone-500">
                    6 đơn phát sinh gần nhất trên tất cả kênh bán.
                  </p>
                </div>
                <Link
                  href="/admin/orders"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                >
                  Xem tất cả
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {data.recent_orders.length === 0 ? (
                <p className="py-10 text-center text-xs text-stone-500">
                  Chưa có đơn hàng nào được ghi nhận.
                </p>
              ) : (
                <div className="divide-y divide-stone-100">
                  {data.recent_orders.map((order) => {
                    const st = ORDER_STATUS_META[order.status] ?? {
                      label: order.status,
                      cls: "border-stone-200 bg-stone-100 text-stone-700",
                    };
                    const ch = CHANNEL_META[order.channel]?.label ?? order.channel;
                    return (
                      <div
                        key={order.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-stone-900">
                              {order.order_code}
                            </span>
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${st.cls}`}
                            >
                              {st.label}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-stone-500">
                            {order.customer_name} · {ch} · {order.warehouse_code} ·{" "}
                            {formatShortTime(order.created_at)}
                          </p>
                        </div>
                        <p className="text-xs font-semibold text-stone-900 tabular-nums">
                          {formatVnd(order.total_vnd)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Channel Mix + Low Stock */}
            <div className="space-y-5 lg:col-span-5">
              {/* Channel Breakdown */}
              <div className="rounded-2xl border border-stone-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-stone-900">
                      Doanh thu theo kênh bán
                    </h2>
                    <p className="text-xs text-stone-500">
                      Tỷ trọng trong {activePeriod.label.toLowerCase()}.
                    </p>
                  </div>
                  <Link
                    href="/admin/analytics"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                  >
                    Báo cáo BI
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>

                {data.channels.length === 0 ? (
                  <p className="py-6 text-center text-xs text-stone-500">
                    Chưa có doanh thu phát sinh trong khoảng thời gian này.
                  </p>
                ) : (
                  <div className="mt-3.5 space-y-3">
                    {data.channels.map((ch) => {
                      const meta = CHANNEL_META[ch.channel] ?? {
                        label: ch.channel,
                        barCls: "bg-stone-700",
                      };
                      return (
                        <div key={ch.channel} className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="font-medium text-stone-800">
                              {meta.label}{" "}
                              <span className="font-normal text-stone-500 tabular-nums">
                                ({ch.orders_count} đơn)
                              </span>
                            </span>
                            <span className="font-semibold text-stone-900 tabular-nums">
                              {formatVnd(ch.net_revenue_vnd)} · {ch.share_pct}%
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                            <div
                              className={`h-full rounded-full ${meta.barCls}`}
                              style={{ width: `${Math.min(100, Math.max(2, ch.share_pct))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Low Stock Snapshot */}
              <div className="rounded-2xl border border-stone-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-stone-900">
                      Cảnh báo tồn kho thấp (&lt; 5)
                    </h2>
                    <p className="text-xs text-stone-500">
                      Các mẫu cần điều chuyển hoặc nhập bổ sung sớm.
                    </p>
                  </div>
                  <Link
                    href="/admin/inventory"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                  >
                    Tồn kho
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>

                {data.low_stock_items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-emerald-700">
                    Tất cả sản phẩm tại các kho đều trên ngưỡng an toàn.
                  </p>
                ) : (
                  <div className="divide-y divide-stone-100">
                    {data.low_stock_items.map((item) => (
                      <div
                        key={`${item.warehouse_code}-${item.sku}`}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-stone-900">
                            {item.product_name}
                          </p>
                          <p className="truncate text-[11px] text-stone-500">
                            {item.sku}
                            {item.color || item.size
                              ? ` · ${[item.color, item.size].filter(Boolean).join(" / ")}`
                              : ""}{" "}
                            · {item.warehouse_code}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                            item.available_qty <= 0
                              ? "border-rose-200 bg-rose-50 text-rose-800"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          Còn {item.available_qty}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Section 4: Balanced 3x3 Quick Module Directory */}
        <section aria-labelledby="modules-heading" className="space-y-3 border-t border-stone-200 pt-6">
          <div>
            <h2 id="modules-heading" className="text-sm font-semibold text-stone-900">
              Danh mục phân hệ quản trị
            </h2>
            <p className="text-xs text-stone-500">
              Truy cập nhanh toàn bộ 9 khu vực nghiệp vụ của hệ thống.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {MODULE_DIRECTORY.map((mod) => {
              const Icon = mod.icon;
              return (
                <Link
                  key={mod.href}
                  href={mod.href}
                  className="group flex items-start gap-3.5 rounded-2xl border border-stone-200 bg-white p-4 transition hover:border-stone-900 hover:shadow-sm"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-800 transition-colors group-hover:bg-stone-900 group-hover:text-white">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-stone-900">{mod.title}</h3>
                      <ArrowRight
                        className="h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:text-stone-900"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-stone-600">{mod.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
