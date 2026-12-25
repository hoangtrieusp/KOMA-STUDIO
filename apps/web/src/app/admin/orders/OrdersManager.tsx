"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Store,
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
  carrier_name?: string | null;
  tracking_code?: string | null;
  tracking_url?: string | null;
  estimated_delivery_date?: string | null;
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
  UNPAID_COD: { label: "COD chưa thu", className: "text-amber-700" },
  PARTIALLY_PAID: { label: "Thanh toán một phần", className: "text-sky-700" },
  PENDING: { label: "Chờ thanh toán", className: "text-amber-700" },
  REFUNDED: { label: "Đã hoàn tiền", className: "text-stone-500" },
  PARTIALLY_REFUNDED: { label: "Hoàn một phần", className: "text-orange-700" },
};

const UNPAID_SET = new Set(["UNPAID", "UNPAID_COD", "PENDING", "PARTIALLY_PAID"]);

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
    className: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  SHIPPING: { label: "Đang giao", className: "border-stone-800 bg-stone-900 text-white" },
  DELIVERED: {
    label: "Đã giao",
    className: "border-teal-200 bg-teal-50 text-teal-800",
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

const CANCELLABLE_STATUSES = new Set([
  "DRAFT",
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PACKING",
  "READY_FOR_PICKUP",
]);

const QUICK_ORDER_STATUS_TABS = [
  { value: "", label: "Tất cả" },
  { value: "PENDING_PAYMENT", label: "Chờ thanh toán" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "PACKING", label: "Đang đóng gói" },
  { value: "READY_FOR_PICKUP", label: "Sẵn sàng nhận" },
  { value: "SHIPPING", label: "Đang giao" },
  { value: "DELIVERED", label: "Đã giao" },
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

const OPEN_RETURN_STATUSES = new Set(["REQUESTED", "APPROVED", "RECEIVED"]);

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

function getReturnSlaInfo(
  createdAt: string,
  status: string,
  nowMs: number,
): { label: string; className: string; overdue: boolean } | null {
  if (!OPEN_RETURN_STATUSES.has(status)) return null;
  const createdMs = new Date(createdAt).getTime();
  if (Number.isNaN(createdMs)) return null;
  const elapsedHours = Math.max(0, Math.floor((nowMs - createdMs) / 3_600_000));
  if (elapsedHours >= 48) {
    return {
      label: `Quá hạn SLA (${elapsedHours}h)`,
      className: "border-red-200 bg-red-50 text-red-700",
      overdue: true,
    };
  }
  if (elapsedHours >= 36) {
    return {
      label: `Sắp quá hạn (${48 - elapsedHours}h còn lại)`,
      className: "border-amber-200 bg-amber-50 text-amber-800",
      overdue: false,
    };
  }
  return {
    label: `Trong hạn SLA (${48 - elapsedHours}h còn lại)`,
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    overdue: false,
  };
}

function csvSafe(value: string | number): string {
  const text = String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

function triggerCsvDownload(filename: string, rows: Array<Array<string | number>>) {
  const lines = rows.map((row) => row.map(csvSafe).join(","));
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function OrdersManager() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "returns" ? "returns" : "orders";
  const initialStatus = (searchParams.get("status") ?? "").trim();
  const initialChannel = (searchParams.get("channel") ?? "").trim();
  const initialQ = (searchParams.get("q") ?? "").trim();
  const drillFrom = (searchParams.get("from") ?? "").trim();
  const drillTo = (searchParams.get("to") ?? "").trim();

  const [tab, setTab] = useState<"orders" | "returns">(initialTab);
  const [orders, setOrders] = useState<AdminOrderItem[]>([]);
  const [returns, setReturns] = useState<AdminReturnItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [channelFilter, setChannelFilter] = useState(initialChannel);
  const [paymentFilter, setPaymentFilter] = useState("");
  const [searchInput, setSearchInput] = useState(initialQ);
  const [appliedQuery, setAppliedQuery] = useState(initialQ);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderItem | null>(null);
  const [carrierName, setCarrierName] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [estimatedDeliveryDate, setEstimatedDeliveryDate] = useState("");

  function openOrderDetail(order: AdminOrderItem | null) {
    setSelectedOrder(order);
    setCarrierName(order?.carrier_name ?? "");
    setTrackingCode(order?.tracking_code ?? "");
    setTrackingUrl(order?.tracking_url ?? "");
    setEstimatedDeliveryDate(order?.estimated_delivery_date ?? "");
  }
  const [orderNote, setOrderNote] = useState("");
  const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const controller = new AbortController();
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

    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(endpoint, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!active) return;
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
          if (!active) return;
          setOrders(data.items ?? []);
          setTotal(data.total ?? 0);
          setTotalPages(Math.max(1, data.total_pages ?? 1));
        } else {
          const data = (await res.json()) as {
            items: AdminReturnItem[];
            total: number;
            total_pages: number;
          };
          if (!active) return;
          setReturns(data.items ?? []);
          setTotal(data.total ?? 0);
          setTotalPages(Math.max(1, data.total_pages ?? 1));
          setNowMs(Date.now());
        }
      } catch (err) {
        if (!active || (err instanceof DOMException && err.name === "AbortError")) return;
        setOrders([]);
        setReturns([]);
        setTotal(0);
        setTotalPages(1);
        setError("Không thể kết nối máy chủ quản trị.");
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [tab, page, statusFilter, channelFilter, paymentFilter, appliedQuery, refreshTick]);

  const orderKpis = useMemo(() => {
    let pageGmv = 0;
    let unpaidCount = 0;
    let signedCount = 0;
    for (const o of orders) {
      pageGmv += o.total_vnd;
      if (UNPAID_SET.has(o.payment_status)) unpaidCount += 1;
      if (o.has_receipt_signature) signedCount += 1;
    }
    return { pageGmv, unpaidCount, signedCount };
  }, [orders]);

  const returnKpis = useMemo(() => {
    let pendingCount = 0;
    let pageRefund = 0;
    let defectiveOrOverdue = 0;
    for (const r of returns) {
      if (OPEN_RETURN_STATUSES.has(r.status)) pendingCount += 1;
      pageRefund += r.refund_vnd;
      const sla = getReturnSlaInfo(r.created_at, r.status, nowMs);
      if (r.is_defective || sla?.overdue) defectiveOrOverdue += 1;
    }
    return { pendingCount, pageRefund, defectiveOrOverdue };
  }, [returns, nowMs]);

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
    setOrderNote("");
  }

  function handleExportOrdersCsv() {
    if (orders.length === 0) return;
    triggerCsvDownload(`koma-don-hang-trang-${page}.csv`, [
      [
        "Mã đơn",
        "Ngày tạo",
        "Người nhận",
        "Kênh bán",
        "Hình thức nhận",
        "Kho",
        "Thanh toán",
        "Hóa đơn điện tử",
        "Trạng thái đơn",
        "Tổng tiền (VND)",
        "Địa chỉ giao hàng",
      ],
      ...orders.map((o) => [
        o.order_code,
        formatDate(o.created_at),
        o.shipping_recipient || "Khách tại quầy",
        CHANNEL_LABELS[o.channel] ?? o.channel,
        FULFILLMENT_LABELS[o.fulfillment_method] ?? o.fulfillment_method,
        WAREHOUSE_LABELS[o.warehouse_code] ?? o.warehouse_code,
        PAYMENT_STATUS_META[o.payment_status]?.label ?? o.payment_status,
        o.has_receipt_signature ? "Đã ký số" : "Chưa ký",
        STATUS_META[o.status]?.label ?? o.status,
        Math.round(o.total_vnd),
        o.shipping_address || "",
      ]),
    ]);
  }

  function handleExportReturnsCsv() {
    if (returns.length === 0) return;
    triggerCsvDownload(`koma-doi-tra-trang-${page}.csv`, [
      [
        "Mã đơn gốc",
        "Ngày yêu cầu",
        "Kho xử lý",
        "Loại yêu cầu",
        "Phân loại QC",
        "Lý do",
        "Giá trị đơn gốc (VND)",
        "Tiền hoàn (VND)",
        "Trạng thái",
      ],
      ...returns.map((r) => [
        r.order_code,
        formatDate(r.created_at),
        WAREHOUSE_LABELS[r.warehouse_code] ?? r.warehouse_code,
        RETURN_TYPE_LABELS[r.type] ?? r.type,
        r.is_defective ? "Hàng lỗi (không nhập lại kho bán mới)" : "Đủ điều kiện kiểm định",
        r.reason.trim() || "Không ghi rõ",
        Math.round(r.order_total_vnd),
        Math.round(r.refund_vnd),
        RETURN_STATUS_META[r.status]?.label ?? r.status,
      ]),
    ]);
  }

  async function handleOrderStatus(
    orderId: string,
    nextStatus: string,
    markPaid = false,
    noteText = "",
    tracking?: {
      carrier_name?: string;
      tracking_code?: string;
      tracking_url?: string;
      estimated_delivery_date?: string;
    },
  ) {
    setBusyId(orderId);
    setMessage(null);
    setError(null);
    try {
      const payload: {
        status: string;
        mark_paid: boolean;
        note?: string;
        carrier_name?: string;
        tracking_code?: string;
        tracking_url?: string;
        estimated_delivery_date?: string;
      } = {
        status: nextStatus,
        mark_paid: markPaid,
      };
      const cleanNote = noteText.trim();
      if (cleanNote) payload.note = cleanNote;
      const cleanCarrier = tracking?.carrier_name?.trim();
      const cleanCode = tracking?.tracking_code?.trim();
      const cleanUrl = tracking?.tracking_url?.trim();
      const cleanEta = tracking?.estimated_delivery_date?.trim();
      if (cleanCarrier) payload.carrier_name = cleanCarrier;
      if (cleanCode) payload.tracking_code = cleanCode;
      if (cleanUrl) payload.tracking_url = cleanUrl;
      if (cleanEta) payload.estimated_delivery_date = cleanEta;

      const res = await fetch(
        `/api/backend/api/v1/admin/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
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
      setMessage(`Đã cập nhật đơn hàng ("${nextLabel}").`);
      setOrderNote("");
      setSelectedOrder((prev) =>
        prev && prev.id === orderId
          ? {
              ...prev,
              status: nextStatus,
              payment_status: markPaid ? "PAID" : prev.payment_status,
              has_receipt_signature: markPaid ? true : prev.has_receipt_signature,
              carrier_name: cleanCarrier ?? prev.carrier_name,
              tracking_code: cleanCode ?? prev.tracking_code,
              tracking_url: cleanUrl ?? prev.tracking_url,
              estimated_delivery_date: cleanEta ?? prev.estimated_delivery_date,
            }
          : prev,
      );
      setRefreshTick((t) => t + 1);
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
      const cleanNote = (returnNotes[returnId] ?? "").trim();
      const payload: { decision: "APPROVE" | "REJECT" | "COMPLETE"; note?: string } = {
        decision,
      };
      if (cleanNote) payload.note = cleanNote;

      const res = await fetch(
        `/api/backend/api/v1/admin/returns/${encodeURIComponent(returnId)}/review`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          detail?: string;
          message?: string;
        } | null;
        setError(body?.message ?? body?.detail ?? `Không thể xử lý yêu cầu trả hàng (${res.status}).`);
        return;
      }
      const label =
        decision === "APPROVE"
          ? "Đã duyệt yêu cầu đổi / trả."
          : decision === "REJECT"
            ? "Đã từ chối yêu cầu đổi / trả."
            : "Đã hoàn tất hoàn tiền và ghi lịch sử thao tác.";
      setMessage(label);
      setReturnNotes((prev) => {
        const next = { ...prev };
        delete next[returnId];
        return next;
      });
      setRefreshTick((t) => t + 1);
    } catch {
      setError("Lỗi kết nối khi duyệt yêu cầu trả hàng.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {drillFrom && drillTo ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/90 px-4 py-2.5 text-xs text-stone-700">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-stone-900">Ngữ cảnh khoan sâu từ Báo cáo:</span>
            <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 font-mono text-[11px] tabular-nums text-stone-800">
              {drillFrom} → {drillTo}
            </span>
            {channelFilter ? (
              <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 font-medium text-stone-800">
                Kênh: {channelFilter}
              </span>
            ) : null}
            {appliedQuery ? (
              <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 font-medium text-stone-800">
                Từ khóa: {appliedQuery}
              </span>
            ) : null}
          </div>
          <Link
            href="/admin/analytics"
            className="inline-flex min-h-[28px] items-center rounded-lg border border-stone-300 bg-white px-2.5 font-medium text-stone-800 transition-colors hover:bg-stone-100"
          >
            ← Quay lại Báo cáo
          </Link>
        </div>
      ) : null}

      {/* KPI Summary Strip */}
      {tab === "orders" ? (
        <section
          aria-label="Tổng quan đơn hàng"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Tổng đơn theo bộ lọc</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {total.toLocaleString("vi-VN")}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Giá trị trang hiện tại</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {formatVnd(orderKpis.pageGmv)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
            <p className="text-[11px] font-medium text-amber-800">Chờ thu tiền / COD</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-amber-900">
              {orderKpis.unpaidCount.toLocaleString("vi-VN")}
              <span className="ml-1 text-xs font-normal text-amber-700">đơn</span>
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
            <p className="text-[11px] font-medium text-emerald-800">Đã ký hóa đơn điện tử</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-900">
              {orderKpis.signedCount.toLocaleString("vi-VN")}
              <span className="ml-1 text-xs font-normal text-emerald-700">
                / {orders.length} đơn
              </span>
            </p>
          </div>
        </section>
      ) : (
        <section
          aria-label="Tổng quan đổi trả"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Tổng yêu cầu đổi / trả</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {total.toLocaleString("vi-VN")}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
            <p className="text-[11px] font-medium text-amber-800">Đang chờ duyệt / kiểm định</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-amber-900">
              {returnKpis.pendingCount.toLocaleString("vi-VN")}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-stone-500">Tổng hoàn tiền trang này</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-950">
              {formatVnd(returnKpis.pageRefund)}
            </p>
          </div>
          <div className="rounded-xl border border-red-200/80 bg-red-50/40 p-3.5">
            <p className="text-[11px] font-medium text-red-800">Hàng lỗi / Quá hạn 48h</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-red-900">
              {returnKpis.defectiveOrOverdue.toLocaleString("vi-VN")}
            </p>
          </div>
        </section>
      )}

      {/* Primary Tab Bar + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => switchTab("orders")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "orders" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Đơn hàng
          </button>
          <button
            type="button"
            onClick={() => switchTab("returns")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "returns" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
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
              Xuất CSV đơn hàng
            </button>
          ) : (
            <button
              type="button"
              disabled={returns.length === 0}
              onClick={handleExportReturnsCsv}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Xuất CSV đổi trả
            </button>
          )}
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {/* Quick Status Pills / SLA Banner */}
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
            Tiêu chuẩn SLA đổi / trả: phản hồi duyệt và kiểm định QC hàng hoàn trong vòng{" "}
            <strong>48 giờ</strong>. Hàng lỗi tách riêng khỏi tồn bán mới; đơn đã xuất hóa đơn điện
            tử cần lập hóa đơn điều chỉnh theo NĐ 70/2025/NĐ-CP.
          </span>
        </div>
      )}

      {/* Search & Facet Filter Bar */}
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
              {appliedQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setAppliedQuery("");
                    setPage(1);
                  }}
                  className="min-h-[38px] rounded-lg border border-stone-200 px-2.5 text-xs text-stone-600 hover:bg-stone-100"
                >
                  Xóa lọc
                </button>
              ) : null}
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
              <option value="UNPAID_COD">COD chưa thu</option>
              <option value="UNPAID">Chưa thanh toán</option>
              <option value="PARTIALLY_PAID">Thanh toán một phần</option>
              <option value="REFUNDED">Đã hoàn tiền</option>
              <option value="PARTIALLY_REFUNDED">Hoàn một phần</option>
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

      {/* Main Data Table */}
      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-stone-200 bg-white" />
      ) : tab === "orders" ? (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã đơn</th>
                <th className="px-4 py-3 font-semibold">Người nhận / Kênh bán</th>
                <th className="px-4 py-3 font-semibold">Kho xử lý</th>
                <th className="px-4 py-3 text-right font-semibold">Thanh toán &amp; HĐĐT</th>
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
                  const isBopis = order.fulfillment_method === "BOPIS";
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
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                          <span>{CHANNEL_LABELS[order.channel] ?? order.channel}</span>
                          <span>·</span>
                          <span
                            className={
                              isBopis ? "inline-flex items-center gap-1 font-medium text-indigo-700" : ""
                            }
                          >
                            {isBopis ? <Store className="h-3 w-3" aria-hidden="true" /> : null}
                            {FULFILLMENT_LABELS[order.fulfillment_method] ?? order.fulfillment_method}
                          </span>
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
                        <p className="mt-0.5">
                          {order.has_receipt_signature ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                              <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                              HĐĐT đã ký
                            </span>
                          ) : (
                            <span className="inline-block rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500">
                              Chưa ký HĐ
                            </span>
                          )}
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
                            onClick={() => {
                              openOrderDetail(order);
                              setOrderNote("");
                            }}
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
                          {order.status === "CONFIRMED" || order.status === "PACKING" ? (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() =>
                                void handleOrderStatus(
                                  order.id,
                                  isBopis ? "READY_FOR_PICKUP" : "SHIPPING",
                                  false,
                                )
                              }
                              className="min-h-[30px] rounded-md bg-stone-900 px-2.5 text-[11px] font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                            >
                              {isBopis ? "Sẵn sàng nhận" : "Giao hàng"}
                            </button>
                          ) : null}
                          {order.status === "SHIPPING" ||
                          order.status === "READY_FOR_PICKUP" ||
                          order.status === "DELIVERED" ? (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() =>
                                void handleOrderStatus(
                                  order.id,
                                  "COMPLETED",
                                  UNPAID_SET.has(order.payment_status),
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
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã đơn gốc &amp; SLA</th>
                <th className="px-4 py-3 font-semibold">Kho xử lý</th>
                <th className="px-4 py-3 font-semibold">Loại, lý do &amp; kiểm định QC</th>
                <th className="px-4 py-3 text-right font-semibold">Hoàn tiền</th>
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
                  const sla = getReturnSlaInfo(ret.created_at, ret.status, nowMs);
                  const canAction =
                    ret.status === "REQUESTED" ||
                    ret.status === "APPROVED" ||
                    ret.status === "RECEIVED";
                  return (
                    <tr key={ret.id} className="align-top hover:bg-stone-50/70">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-stone-900">{ret.order_code}</p>
                        <p className="text-[11px] tabular-nums text-stone-500">
                          {formatDate(ret.created_at)}
                        </p>
                        {sla ? (
                          <span
                            className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${sla.className}`}
                          >
                            {sla.overdue ? (
                              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                            ) : (
                              <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                            )}
                            {sla.label}
                          </span>
                        ) : null}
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
                            Hàng lỗi — tách riêng, không nhập tồn bán mới
                          </span>
                        ) : (
                          <span className="mt-1 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                            Đủ điều kiện kiểm định nhập lại kho
                          </span>
                        )}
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
                        <div className="flex flex-col items-end gap-1.5">
                          {canAction ? (
                            <input
                              type="text"
                              value={returnNotes[ret.id] ?? ""}
                              onChange={(e) =>
                                setReturnNotes((prev) => ({ ...prev, [ret.id]: e.target.value }))
                              }
                              placeholder="Ghi chú QC / đối soát…"
                              aria-label={`Ghi chú xử lý yêu cầu ${ret.order_code}`}
                              className="w-44 rounded-md border border-stone-200 bg-stone-50/70 px-2 py-1 text-[11px] focus:border-stone-900 focus:bg-white focus:outline-none"
                            />
                          ) : null}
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

      {/* Pagination */}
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
                <dt className="text-stone-500">Hóa đơn điện tử</dt>
                <dd className="font-medium text-stone-800">
                  {selectedOrder.has_receipt_signature
                    ? "Đã ký số (NĐ 70/2025: điều chỉnh nếu phát sinh hoàn trả)"
                    : "Chưa ký số — tự động ký khi xác nhận thu tiền"}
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

            {/* Thông tin vận chuyển / mã vận đơn */}
            {selectedOrder.fulfillment_method === "DELIVERY" ? (
              <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-3">
                <p className="text-[11px] font-semibold text-stone-700">
                  Thông tin vận chuyển &amp; mã vận đơn
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="order-carrier"
                      className="block text-[11px] font-medium text-stone-600"
                    >
                      Nhà vận chuyển
                    </label>
                    <select
                      id="order-carrier"
                      value={carrierName}
                      onChange={(e) => setCarrierName(e.target.value)}
                      className="mt-1 min-h-[36px] w-full rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 text-xs focus:border-stone-900 focus:bg-white focus:outline-none"
                    >
                      <option value="">-- Chọn đơn vị --</option>
                      <option value="GHN">Giao Hàng Nhanh (GHN)</option>
                      <option value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</option>
                      <option value="Viettel Post">Viettel Post</option>
                      <option value="J&T Express">J&amp;T Express</option>
                      <option value="KOMA Express">Giao nội bộ KOMA</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="order-tracking-code"
                      className="block text-[11px] font-medium text-stone-600"
                    >
                      Mã vận đơn
                    </label>
                    <input
                      id="order-tracking-code"
                      type="text"
                      value={trackingCode}
                      onChange={(e) => setTrackingCode(e.target.value)}
                      placeholder="VD: GHN8829103"
                      className="mt-1 min-h-[36px] w-full rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 font-mono text-xs focus:border-stone-900 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="order-tracking-url"
                      className="block text-[11px] font-medium text-stone-600"
                    >
                      Link tra cứu (tuỳ chọn)
                    </label>
                    <input
                      id="order-tracking-url"
                      type="url"
                      value={trackingUrl}
                      onChange={(e) => setTrackingUrl(e.target.value)}
                      placeholder="https://donhang.ghn.vn/..."
                      className="mt-1 min-h-[36px] w-full rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 text-xs focus:border-stone-900 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="order-eta"
                      className="block text-[11px] font-medium text-stone-600"
                    >
                      Dự kiến giao
                    </label>
                    <input
                      id="order-eta"
                      type="date"
                      value={estimatedDeliveryDate}
                      onChange={(e) => setEstimatedDeliveryDate(e.target.value)}
                      className="mt-1 min-h-[36px] w-full rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 text-xs focus:border-stone-900 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busyId === selectedOrder.id || (!carrierName.trim() && !trackingCode.trim())}
                    onClick={() =>
                      void handleOrderStatus(
                        selectedOrder.id,
                        selectedOrder.status,
                        false,
                        orderNote,
                        {
                          carrier_name: carrierName,
                          tracking_code: trackingCode,
                          tracking_url: trackingUrl,
                          estimated_delivery_date: estimatedDeliveryDate,
                        },
                      )
                    }
                    className="min-h-[34px] rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-40"
                  >
                    Lưu vận đơn
                  </button>
                </div>
              </div>
            ) : null}

            {/* Ghi chú vận hành */}
            <div className="mt-4 border-t border-stone-100 pt-3">
              <label
                htmlFor="order-status-note"
                className="block text-[11px] font-medium text-stone-600"
              >
                Ghi chú xử lý (lưu vào lịch sử thao tác)
              </label>
              <input
                id="order-status-note"
                type="text"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="VD: Đã gọi xác nhận COD, bàn giao GHN mã vận đơn..."
                className="mt-1 min-h-[36px] w-full rounded-lg border border-stone-200 bg-stone-50/70 px-3 text-xs focus:border-stone-900 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 pt-4">
              {selectedOrder.has_receipt_signature ? (
                <a
                  href={`/api/backend/api/v1/orders/${encodeURIComponent(selectedOrder.id)}/receipt.pdf`}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Tải hoá đơn PDF
                </a>
              ) : null}
              {CANCELLABLE_STATUSES.has(selectedOrder.status) ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() =>
                    void handleOrderStatus(selectedOrder.id, "CANCELLED", false, orderNote)
                  }
                  className="min-h-[36px] rounded-lg border border-red-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Huỷ đơn
                </button>
              ) : null}
              {selectedOrder.status === "PENDING_PAYMENT" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() =>
                    void handleOrderStatus(selectedOrder.id, "CONFIRMED", false, orderNote)
                  }
                  className="min-h-[36px] rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  Xác nhận đơn
                </button>
              ) : null}
              {selectedOrder.status === "CONFIRMED" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() =>
                    void handleOrderStatus(selectedOrder.id, "PACKING", false, orderNote)
                  }
                  className="min-h-[36px] rounded-lg border border-stone-300 px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                >
                  Đóng gói
                </button>
              ) : null}
              {selectedOrder.status === "CONFIRMED" || selectedOrder.status === "PACKING" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() =>
                    void handleOrderStatus(
                      selectedOrder.id,
                      selectedOrder.fulfillment_method === "BOPIS"
                        ? "READY_FOR_PICKUP"
                        : "SHIPPING",
                      false,
                      orderNote,
                      selectedOrder.fulfillment_method === "DELIVERY"
                        ? {
                            carrier_name: carrierName,
                            tracking_code: trackingCode,
                            tracking_url: trackingUrl,
                            estimated_delivery_date: estimatedDeliveryDate,
                          }
                        : undefined,
                    )
                  }
                  className="min-h-[36px] rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  {selectedOrder.fulfillment_method === "BOPIS"
                    ? "Báo sẵn sàng nhận"
                    : "Chuyển giao hàng"}
                </button>
              ) : null}
              {selectedOrder.status === "SHIPPING" ||
              selectedOrder.status === "READY_FOR_PICKUP" ||
              selectedOrder.status === "DELIVERED" ? (
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() =>
                    void handleOrderStatus(
                      selectedOrder.id,
                      "COMPLETED",
                      UNPAID_SET.has(selectedOrder.payment_status),
                      orderNote,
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
