"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { formatVnd } from "@/lib/format";

interface AdminOrderItem {
  id: string;
  order_code: string;
  channel: string;
  fulfillment_method: string;
  warehouse_id: string;
  warehouse_code: string;
  status: string;
  payment_status: string;
  subtotal_vnd?: number;
  discount_amount_vnd?: number;
  shipping_fee_vnd?: number;
  total_vnd: number;
  shipping_recipient?: string | null;
  shipping_address?: string | null;
  has_receipt_signature: boolean;
  created_at: string;
}

interface AdminReturnItem {
  id: string;
  order_id: string;
  order_code: string;
  order_total_vnd: number;
  warehouse_code: string;
  type: string;
  status: string;
  is_defective: boolean;
  refund_vnd: number;
  reason: string;
  created_at: string;
}

const CHANNEL_LABELS: Record<string, string> = {
  WEB: "Website",
  POS: "Tại quầy",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

const FULFILLMENT_LABELS: Record<string, string> = {
  DELIVERY: "Giao tận nơi",
  BOPIS: "Nhận tại cửa hàng",
  POS_TAKEAWAY: "Mua tại quầy",
};

const PAYMENT_STATUS_META: Record<string, { label: string; className: string }> = {
  PAID: { label: "Đã thanh toán", className: "text-emerald-700" },
  UNPAID: { label: "Chưa thanh toán", className: "text-amber-700" },
  PENDING: { label: "Chờ thanh toán", className: "text-amber-700" },
  REFUNDED: { label: "Đã hoàn tiền", className: "text-stone-500" },
  PARTIALLY_REFUNDED: { label: "Hoàn một phần", className: "text-orange-700" },
};

const WAREHOUSE_LABELS: Record<string, string> = {
  "HUB-HCM": "Kho Tổng TP. HCM",
  "HCM-Q1": "CH Quận 1",
  "HCM-TD": "CH Thủ Đức",
  "HN-CG": "CH Cầu Giấy",
};

const STATUS_META: Record<string, { label: string; className: string }> = {
  DRAFT: { label: "Nháp", className: "border-stone-200 bg-stone-50 text-stone-600" },
  PENDING_PAYMENT: {
    label: "Chờ thanh toán",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  CONFIRMED: { label: "Đã xác nhận", className: "border-sky-200 bg-sky-50 text-sky-800" },
  PACKING: { label: "Đang đóng gói", className: "border-stone-300 bg-stone-100 text-stone-800" },
  READY_FOR_PICKUP: {
    label: "Sẵn sàng nhận",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  },
  SHIPPING: { label: "Đang giao", className: "border-stone-300 bg-stone-900 text-white" },
  DELIVERED: {
    label: "Đã giao",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  COMPLETED: {
    label: "Hoàn thành",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  CANCELLED: { label: "Đã huỷ", className: "border-stone-200 bg-stone-100 text-stone-500" },
  RETURN_REQUESTED: {
    label: "Chờ trả hàng",
    className: "border-orange-200 bg-orange-50 text-orange-800",
  },
  RETURNED: { label: "Đã trả hàng", className: "border-red-200 bg-red-50 text-red-700" },
};

const QUICK_ORDER_STATUS_TABS = [
  { value: "", label: "Tất cả" },
  { value: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "SHIPPING", label: "Đang giao" },
  { value: "COMPLETED", label: "Hoàn thành" },
  { value: "CANCELLED", label: "Đã huỷ" },
] as const;

const RETURN_STATUS_META: Record<string, { label: string; className: string }> = {
  REQUESTED: { label: "Chờ duyệt", className: "border-amber-200 bg-amber-50 text-amber-800" },
  APPROVED: { label: "Đã duyệt", className: "border-sky-200 bg-sky-50 text-sky-800" },
  RECEIVED: {
    label: "Đã nhận hàng hoàn",
    className: "border-stone-300 bg-stone-100 text-stone-800",
  },
  COMPLETED: {
    label: "Đã hoàn tất",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  REJECTED: { label: "Từ chối", className: "border-red-200 bg-red-50 text-red-700" },
};

const RETURN_TYPE_LABELS: Record<string, string> = {
  RETURN: "Trả hàng hoàn tiền",
  EXCHANGE: "Đổi sản phẩm",
  REFUND_ONLY: "Hoàn tiền (không trả hàng)",
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function csvSafe(value: string | number): string {
  const text = String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

export function OrdersManager() {
  const [tab, setTab] = useState<"orders" | "returns">("orders");
  const [orders, setOrders] = useState<AdminOrderItem[]>([]);
  const [returns, setReturns] = useState<AdminReturnItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderItem | null>(null);
  const reqSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ page: String(page), page_size: "15" });
    if (statusFilter) qs.set("status", statusFilter);
    if (tab === "orders") {
      if (channelFilter) qs.set("channel", channelFilter);
      if (paymentFilter) qs.set("payment_status", paymentFilter);
      if (appliedQuery) qs.set("q", appliedQuery);
    }

    const endpoint =
      tab === "orders"
        ? `/api/backend/api/v1/admin/orders?${qs.toString()}`
        : `/api/backend/api/v1/admin/returns?${qs.toString()}`;

    try {
      const res = await fetch(endpoint, { credentials: "include", cache: "no-store" });
      if (seq !== reqSeqRef.current) return;
      if (!res.ok) {
        setOrders([]);
        setReturns([]);
        setTotal(0);
        setTotalPages(1);
        setError(
          tab === "orders"
            ? "Không thể tải danh sách đơn hàng. Vui lòng kiểm tra quyền truy cập."
            : "Không thể tải danh sách yêu cầu đổi / trả. Vui lòng thử lại.",
        );
        return;
      }
      if (tab === "orders") {
        const data = (await res.json()) as {
          items: AdminOrderItem[];
          total: number;
          total_pages: number;
        };
        if (seq !== reqSeqRef.current) return;
        setOrders(data.items ?? []);
        setTotal(data.total ?? 0);
        setTotalPages(Math.max(1, data.total_pages ?? 1));
      } else {
        const data = (await res.json()) as {
          items: AdminReturnItem[];
          total: number;
          total_pages: number;
        };
        if (seq !== reqSeqRef.current) return;
        setReturns(data.items ?? []);
        setTotal(data.total ?? 0);
        setTotalPages(Math.max(1, data.total_pages ?? 1));
      }
    } catch {
      if (seq !== reqSeqRef.current) return;
      setOrders([]);
      setReturns([]);
      setTotal(0);
      setTotalPages(1);
      setError("Không thể kết nối máy chủ quản trị.");
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [tab, page, statusFilter, channelFilter, paymentFilter, appliedQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  function switchTab(nextTab: "orders" | "returns") {
    if (nextTab === tab) return;
    setTab(nextTab);
    setOrders([]);
    setReturns([]);
    setTotal(0);
    setTotalPages(1);
    setPage(1);
    setStatusFilter("");
    setChannelFilter("");
    setPaymentFilter("");
    setError(null);
    setMessage(null);
    setSelectedOrder(null);
  }

  function handleExportOrdersCsv() {
    if (orders.length === 0) return;
    const headers = [
      "Mã đơn",
      "Ngày tạo",
      "Người nhận",
      "Kênh bán",
      "Hình thức nhận",
      "Kho",
      "Thanh toán",
      "Trạng thái đơn",
      "Tổng tiền (VND)",
      "Địa chỉ giao hàng",
    ];
    const lines = [
      headers.map(csvSafe).join(","),
      ...orders.map((o) =>
        [
          o.order_code,
          formatDate(o.created_at),
          o.shipping_recipient || "Khách tại quầy",
          CHANNEL_LABELS[o.channel] ?? o.channel,
          FULFILLMENT_LABELS[o.fulfillment_method] ?? o.fulfillment_method,
          WAREHOUSE_LABELS[o.warehouse_code] ?? o.warehouse_code,
          PAYMENT_STATUS_META[o.payment_status]?.label ?? o.payment_status,
          STATUS_META[o.status]?.label ?? o.status,
          Math.round(o.total_vnd),
          o.shipping_address || "",
        ]
          .map(csvSafe)
          .join(","),
      ),
    ];
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `koma-don-hang-trang-${page}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleOrderStatus(orderId: string, nextStatus: string, markPaid = false) {
    setBusyId(orderId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/admin/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ status: nextStatus, mark_paid: markPaid }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          detail?: string;
          message?: string;
        } | null;
        setError(body?.message ?? body?.detail ?? `Không thể chuyển trạng thái (${res.status}).`);
        return;
      }
      const nextLabel = STATUS_META[nextStatus]?.label ?? nextStatus;
      setMessage(`Đã cập nhật trạng thái đơn sang "${nextLabel}".`);
      setSelectedOrder((prev) =>
        prev && prev.id === orderId
          ? {
              ...prev,
              status: nextStatus,
              payment_status: markPaid ? "PAID" : prev.payment_status,
            }
          : prev,
      );
      await loadData();
    } catch {
      setError("Lỗi kết nối khi cập nhật đơn hàng.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReviewReturn(
    returnId: string,
    decision: "APPROVE" | "REJECT" | "COMPLETE",
  ) {
    setBusyId(returnId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/admin/returns/${encodeURIComponent(returnId)}/review`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ decision }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? `Không thể xử lý yêu cầu trả hàng (${res.status}).`);
        return;
      }
      const label =
        decision === "APPROVE"
          ? "Đã duyệt yêu cầu đổi / trả."
          : decision === "REJECT"
            ? "Đã từ chối yêu cầu đổi / trả."
            : "Đã hoàn tất hoàn tiền và ghi nhật ký kiểm toán.";
      setMessage(label);
      await loadData();
    } catch {
      setError("Lỗi kết nối khi duyệt yêu cầu trả hàng.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => switchTab("orders")}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "orders" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            Đơn hàng
          </button>
          <button
            type="button"
            onClick={() => switchTab("returns")}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "returns" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            Yêu cầu đổi / trả
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === "orders" ? (
            <button
              type="button"
              disabled={orders.length === 0}
              onClick={handleExportOrdersCsv}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Xuất trang hiện tại (.csv)
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {tab === "orders" ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Lọc nhanh trạng thái đơn hàng"
        >
          {QUICK_ORDER_STATUS_TABS.map((item) => (
            <button
              key={item.value || "all"}
              type="button"
              aria-pressed={statusFilter === item.value}
              onClick={() => {
                setStatusFilter(item.value);
                setPage(1);
              }}
              className={`min-h-[34px] rounded-full px-3.5 text-xs font-medium transition-colors ${
                statusFilter === item.value
                  ? "bg-stone-900 text-white"
                  : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950">
          <Clock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            Tiêu chuẩn xử lý đổi / trả: phản hồi duyệt và kiểm tra hàng hoàn trong vòng{" "}
            <strong>48 giờ</strong> kể từ khi nhận kiện hàng hoàn. Hàng lỗi cần tách riêng khỏi tồn
            bán mới.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3">
        {tab === "orders" ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedQuery(searchInput.trim());
                setPage(1);
              }}
              className="flex min-w-[220px] flex-1 items-center gap-2"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
                  aria-hidden="true"
                />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm mã đơn hoặc tên người nhận…"
                  className="min-h-[38px] w-full rounded-lg border border-stone-200 bg-stone-50/50 pr-3 pl-9 text-xs focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="min-h-[38px] rounded-lg bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-700"
              >
                Tìm
              </button>
            </form>

            <select
              aria-label="Lọc kênh bán"
              value={channelFilter}
              onChange={(e) => {
                setChannelFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] rounded-lg border border-stone-200 bg-white px-3 text-xs text-stone-800"
            >
              <option value="">Tất cả kênh</option>
              <option value="WEB">Website</option>
              <option value="POS">Tại quầy (POS)</option>
              <option value="SHOPEE">Shopee</option>
              <option value="TIKTOK">TikTok Shop</option>
            </select>

            <select
              aria-label="Lọc trạng thái thanh toán"
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[38px] rounded-lg border border-stone-200 bg-white px-3 text-xs text-stone-800"
            >
              <option value="">Tất cả thanh toán</option>
              <option value="PAID">Đã thanh toán</option>
              <option value="UNPAID">Chưa thanh toán</option>
              <option value="REFUNDED">Đã hoàn tiền</option>
            </select>
          </>
        ) : (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Lọc trạng thái yêu cầu đổi trả"
          >
            {[
              { value: "", label: "Tất cả" },
              ...Object.entries(RETURN_STATUS_META).map(([k, v]) => ({ value: k, label: v.label })),
            ].map((opt) => (
              <button
                key={opt.value || "all"}
                type="button"
                aria-pressed={statusFilter === opt.value}
                onClick={() => {
                  setStatusFilter(opt.value);
                  setPage(1);
                }}
                className={`min-h-[34px] rounded-full px-3 text-xs font-medium transition-colors ${
                  statusFilter === opt.value
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <span className="ml-auto text-xs font-medium text-stone-500 tabular-nums">
          {loading ? "Đang tải…" : `${total.toLocaleString("vi-VN")} bản ghi`}
        </span>
      </div>

      {message ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          {message}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-stone-200 bg-white" />
      ) : tab === "orders" ? (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã đơn</th>
                <th className="px-4 py-3 font-semibold">Người nhận / Kênh bán</th>
                <th className="px-4 py-3 font-semibold">Kho xử lý</th>
                <th className="px-4 py-3 text-right font-semibold">Tổng tiền</th>
                <th className="px-4 py-3 font-semibold">Trạng thái</th>
                <th className="px-4 py-3 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-stone-500">
                    Chưa có đơn hàng phù hợp bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const statusMeta = STATUS_META[order.status] ?? {
                    label: order.status,
                    className: "border-stone-200 bg-stone-100 text-stone-700",
                  };
                  const payMeta = PAYMENT_STATUS_META[order.payment_status] ?? {
                    label: order.payment_status,
                    className: "text-stone-500",
                  };
                  return (
                    <tr key={order.id} className="align-top hover:bg-stone-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-stone-900">{order.order_code}</p>
                        <p className="text-[11px] tabular-nums text-stone-500">
                          {formatDate(order.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-stone-900">
                          {order.shipping_recipient || "Khách tại quầy"}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {CHANNEL_LABELS[order.channel] ?? order.channel} ·{" "}
                          {FULFILLMENT_LABELS[order.fulfillment_method] ?? order.fulfillment_method}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-stone-700">
                        <p className="font-medium">
                          {WAREHOUSE_LABELS[order.warehouse_code] ?? order.warehouse_code}
                        </p>
                        <p className="font-mono text-[10px] text-stone-400">
                          {order.warehouse_code}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="font-semibold tabular-nums text-stone-900">
                          {formatVnd(order.total_vnd)}
                        </p>
                        <p className={`text-[11px] font-medium ${payMeta.className}`}>
                          {payMeta.label}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            Chi tiết
                          </button>
                          {order.status === "PENDING_PAYMENT" ? (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => void handleOrderStatus(order.id, "CONFIRMED", false)}
                              className="min-h-[30px] rounded-md bg-stone-900 px-2.5 text-[11px] font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                            >
                              Xác nhận
                            </button>
                          ) : null}
                          {order.status === "CONFIRMED" ? (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => void handleOrderStatus(order.id, "SHIPPING", false)}
                              className="min-h-[30px] rounded-md bg-stone-900 px-2.5 text-[11px] font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                            >
                              Giao hàng
                            </button>
                          ) : null}
                          {order.status === "SHIPPING" || order.status === "READY_FOR_PICKUP" ? (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() =>
                                void handleOrderStatus(
                                  order.id,
                                  "COMPLETED",
                                  order.payment_status !== "PAID",
                                )
                              }
                              className="min-h-[30px] rounded-md bg-emerald-700 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                            >
                              Hoàn tất
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã đơn gốc</th>
                <th className="px-4 py-3 font-semibold">Kho xử lý</th>
                <th className="px-4 py-3 font-semibold">Loại &amp; Lý do</th>
                <th className="px-4 py-3 text-right font-semibold">Giá trị đơn / Hoàn tiền</th>
                <th className="px-4 py-3 font-semibold">Trạng thái</th>
                <th className="px-4 py-3 text-right font-semibold">Xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {returns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-stone-500">
                    Chưa có yêu cầu đổi / trả phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                returns.map((ret) => {
                  const retMeta = RETURN_STATUS_META[ret.status] ?? {
                    label: ret.status,
                    className: "border-stone-200 bg-stone-100 text-stone-700",
                  };
                  return (
                    <tr key={ret.id} className="align-top hover:bg-stone-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-stone-900">{ret.order_code}</p>
                        <p className="text-[11px] tabular-nums text-stone-500">
                          {formatDate(ret.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-stone-800">
                          {WAREHOUSE_LABELS[ret.warehouse_code] ?? ret.warehouse_code}
                        </p>
                        <p className="font-mono text-[10px] text-stone-400">{ret.warehouse_code}</p>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-stone-700">
                        <p className="font-medium text-stone-900">
                          {RETURN_TYPE_LABELS[ret.type] ?? ret.type}
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone-600">
                          {ret.reason.trim() || "Khách không ghi lý do cụ thể"}
                        </p>
                        {ret.is_defective ? (
                          <span className="mt-1 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                            Hàng lỗi — không nhập lại kho bán mới
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="font-semibold tabular-nums text-stone-900">
                          {formatVnd(ret.refund_vnd)}
                        </p>
                        <p className="text-[11px] tabular-nums text-stone-500">
                          Đơn gốc: {formatVnd(ret.order_total_vnd)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${retMeta.className}`}
                        >
                          {retMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {ret.status === "REQUESTED" ? (
                            <>
                              <button
                                type="button"
                                disabled={busyId === ret.id}
                                onClick={() => void handleReviewReturn(ret.id, "APPROVE")}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-stone-900 px-2.5 text-[11px] font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                              >
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Duyệt
                              </button>
                              <button
                                type="button"
                                disabled={busyId === ret.id}
                                onClick={() => void handleReviewReturn(ret.id, "REJECT")}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-red-200 px-2.5 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                                Từ chối
                              </button>
                            </>
                          ) : null}
                          {ret.status === "APPROVED" || ret.status === "RECEIVED" ? (
                            <button
                              type="button"
                              disabled={busyId === ret.id}
                              onClick={() => void handleReviewReturn(ret.id, "COMPLETE")}
                              className="min-h-[30px] rounded-md bg-emerald-700 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                            >
                              Hoàn tất hoàn tiền
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {!loading && totalPages > 1 ? (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Trước
          </button>
          <span className="text-xs text-stone-600 tabular-nums">
            Trang {page.toLocaleString("vi-VN")} / {totalPages.toLocaleString("vi-VN")}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
          >
            Sau
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Modal chi tiết đơn hàng */}
      {selectedOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết đơn hàng ${selectedOrder.order_code}`}
        >
          <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">
                  Chi tiết đơn hàng
                </p>
                <h3 className="mt-0.5 font-mono text-base font-semibold text-stone-900">
                  {selectedOrder.order_code}
                </h3>
                <p className="text-xs text-stone-500">{formatDate(selectedOrder.created_at)}</p>
              </div>
              <button
                type="button"
                aria-label="Đóng chi tiết đơn"
                onClick={() => setSelectedOrder(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Trạng thái đơn</dt>
                <dd className="font-semibold text-stone-900">
                  {STATUS_META[selectedOrder.status]?.label ?? selectedOrder.status}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Thanh toán</dt>
                <dd
                  className={`font-semibold ${
                    PAYMENT_STATUS_META[selectedOrder.payment_status]?.className ?? "text-stone-800"
                  }`}
                >
                  {PAYMENT_STATUS_META[selectedOrder.payment_status]?.label ??
                    selectedOrder.payment_status}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Kênh bán / Hình thức</dt>
                <dd className="font-medium text-stone-800">
                  {CHANNEL_LABELS[selectedOrder.channel] ?? selectedOrder.channel} ·{" "}
                  {FULFILLMENT_LABELS[selectedOrder.fulfillment_method] ??
                    selectedOrder.fulfillment_method}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Kho xử lý</dt>
                <dd className="font-medium text-stone-800">
                  {WAREHOUSE_LABELS[selectedOrder.warehouse_code] ?? selectedOrder.warehouse_code}
                </dd>
              </div>
              <div className="border-t border-stone-100 pt-2.5">
                <dt className="text-stone-500">Người nhận</dt>
                <dd className="mt-0.5 font-medium text-stone-900">
                  {selectedOrder.shipping_recipient || "Khách tại quầy"}
                </dd>
                {selectedOrder.shipping_address ? (
                  <dd className="mt-0.5 text-stone-600">{selectedOrder.shipping_address}</dd>
                ) : null}
              </div>
              <div className="space-y-1 border-t border-stone-100 pt-2.5">
                {typeof selectedOrder.subtotal_vnd === "number" ? (
                  <div className="flex justify-between">
                    <dt className="text-stone-500">Tạm tính</dt>
                    <dd className="tabular-nums">{formatVnd(selectedOrder.subtotal_vnd)}</dd>
                  </div>
                ) : null}
                {typeof selectedOrder.discount_amount_vnd === "number" &&
                selectedOrder.discount_amount_vnd > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-stone-500">Giảm giá</dt>
                    <dd className="tabular-nums text-emerald-700">
                      −{formatVnd(selectedOrder.discount_amount_vnd)}
                    </dd>
                  </div>
                ) : null}
                {typeof selectedOrder.shipping_fee_vnd === "number" ? (
                  <div className="flex justify-between">
                    <dt className="text-stone-500">Phí vận chuyển</dt>
                    <dd className="tabular-nums">{formatVnd(selectedOrder.shipping_fee_vnd)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between pt-1 text-sm font-semibold text-stone-900">
                  <dt>Tổng cộng</dt>
                  <dd className="tabular-nums">{formatVnd(selectedOrder.total_vnd)}</dd>
                </div>
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 pt-4">
              {selectedOrder.has_receipt_signature ? (
                <a
                  href={`/api/backend/api/v1/orders/${encodeURIComponent(selectedOrder.id)}/receipt.pdf`}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Tải hoá đơn PDF
                </a>
              ) : null}
              {selectedOrder.status === "PENDING_PAYMENT" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() => void handleOrderStatus(selectedOrder.id, "CONFIRMED", false)}
                  className="min-h-[36px] rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  Xác nhận đơn
                </button>
              ) : null}
              {selectedOrder.status === "CONFIRMED" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() => void handleOrderStatus(selectedOrder.id, "SHIPPING", false)}
                  className="min-h-[36px] rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  Chuyển giao hàng
                </button>
              ) : null}
              {selectedOrder.status === "SHIPPING" ||
              selectedOrder.status === "READY_FOR_PICKUP" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() =>
                    void handleOrderStatus(
                      selectedOrder.id,
                      "COMPLETED",
                      selectedOrder.payment_status !== "PAID",
                    )
                  }
                  className="min-h-[36px] rounded-lg bg-emerald-700 px-3.5 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  Hoàn tất &amp; thu tiền
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
