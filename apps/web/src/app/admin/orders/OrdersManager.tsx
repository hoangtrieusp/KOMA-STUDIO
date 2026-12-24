"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight, RefreshCw, Search, X } from "lucide-react";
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

const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PACKING",
  "READY_FOR_PICKUP",
  "SHIPPING",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
  "RETURN_REQUESTED",
  "RETURNED",
] as const;

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Nháp",
  PENDING_PAYMENT: "Chờ thanh toán",
  CONFIRMED: "Đã xác nhận",
  PACKING: "Đang đóng gói",
  READY_FOR_PICKUP: "Sẵn sàng nhận (BOPIS)",
  SHIPPING: "Đang giao",
  DELIVERED: "Đã giao",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã huỷ",
  RETURN_REQUESTED: "Chờ trả hàng",
  RETURNED: "Đã trả hàng",
};

const RETURN_STATUS_LABELS: Record<string, string> = {
  REQUESTED: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  RECEIVED: "Đã nhận hàng hoàn",
  COMPLETED: "Đã hoàn tất",
  REJECTED: "Từ chối",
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

export function OrdersManager() {
  const [tab, setTab] = useState<"orders" | "returns">("orders");
  const [orders, setOrders] = useState<AdminOrderItem[]>([]);
  const [returns, setReturns] = useState<AdminReturnItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ page: String(page), page_size: "15" });
    if (statusFilter) qs.set("status", statusFilter);
    if (tab === "orders" && appliedQuery) qs.set("q", appliedQuery);

    const endpoint =
      tab === "orders"
        ? `/api/backend/api/v1/admin/orders?${qs.toString()}`
        : `/api/backend/api/v1/admin/returns?${qs.toString()}`;

    try {
      const res = await fetch(endpoint, { credentials: "include", cache: "no-store" });
      if (!res.ok) {
        setError("Không thể tải dữ liệu đơn hàng. Vui lòng kiểm tra quyền truy cập.");
        return;
      }
      if (tab === "orders") {
        const data = (await res.json()) as {
          items: AdminOrderItem[];
          total: number;
          total_pages: number;
        };
        setOrders(data.items ?? []);
        setTotal(data.total ?? 0);
        setTotalPages(Math.max(1, data.total_pages ?? 1));
      } else {
        const data = (await res.json()) as {
          items: AdminReturnItem[];
          total: number;
          total_pages: number;
        };
        setReturns(data.items ?? []);
        setTotal(data.total ?? 0);
        setTotalPages(Math.max(1, data.total_pages ?? 1));
      }
    } catch {
      setError("Không thể kết nối máy chủ quản trị.");
    } finally {
      setLoading(false);
    }
  }, [tab, page, statusFilter, appliedQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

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
        const body = (await res.json().catch(() => null)) as { detail?: string; message?: string } | null;
        setError(body?.message ?? body?.detail ?? `Không thể chuyển trạng thái (${res.status}).`);
        return;
      }
      setMessage(`Đã cập nhật trạng thái đơn sang ${STATUS_LABELS[nextStatus] ?? nextStatus}.`);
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
      setMessage("Đã xử lý yêu cầu trả hàng và ghi nhật ký kiểm toán.");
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
            onClick={() => {
              setTab("orders");
              setStatusFilter("");
              setPage(1);
            }}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "orders" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            Đơn hàng
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("returns");
              setStatusFilter("");
              setPage(1);
            }}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors ${
              tab === "returns" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            Yêu cầu đổi / trả
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Làm mới
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3">
        {tab === "orders" ? (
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
        ) : null}

        <select
          aria-label="Lọc trạng thái"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="min-h-[38px] rounded-lg border border-stone-200 bg-white px-3 text-xs"
        >
          <option value="">Tất cả trạng thái</option>
          {tab === "orders"
            ? ORDER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st] ?? st}
                </option>
              ))
            : Object.entries(RETURN_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
        </select>
        <span className="ml-auto text-xs text-stone-500 tabular-nums">{total} bản ghi</span>
      </div>

      {message ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-stone-200 bg-white" />
      ) : tab === "orders" ? (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã đơn</th>
                <th className="px-4 py-3 font-semibold">Người nhận / Kênh</th>
                <th className="px-4 py-3 font-semibold">Kho</th>
                <th className="px-4 py-3 font-semibold">Tổng tiền</th>
                <th className="px-4 py-3 font-semibold">Trạng thái</th>
                <th className="px-4 py-3 font-semibold">Thao tác nhanh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                    Chưa có đơn hàng phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr key={order.id} className="align-top hover:bg-stone-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold text-stone-900">{order.order_code}</p>
                      <p className="text-[11px] text-stone-500">{formatDate(order.created_at)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-stone-900">
                        {order.shipping_recipient || "Khách tại quầy"}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {order.channel} · {order.fulfillment_method}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-stone-700">{order.warehouse_code}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold tabular-nums">{formatVnd(order.total_vnd)}</p>
                      <p className="text-[11px] text-stone-500">{order.payment_status}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-block rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium">
                        {STATUS_LABELS[order.status] ?? order.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {order.status === "PENDING_PAYMENT" ? (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => void handleOrderStatus(order.id, "CONFIRMED", false)}
                            className="rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-600 disabled:opacity-50"
                          >
                            Xác nhận
                          </button>
                        ) : null}
                        {order.status === "CONFIRMED" ? (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => void handleOrderStatus(order.id, "SHIPPING", false)}
                            className="rounded-md bg-indigo-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-600 disabled:opacity-50"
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
                            className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                          >
                            Hoàn tất & Thu tiền
                          </button>
                        ) : null}
                        {order.has_receipt_signature ? (
                          <a
                            href={`/api/backend/api/v1/orders/${encodeURIComponent(order.id)}/receipt.pdf`}
                            className="rounded-md border border-stone-300 px-2.5 py-1 text-[11px] font-medium hover:bg-stone-100"
                          >
                            PDF
                          </a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Đơn hàng</th>
                <th className="px-4 py-3 font-semibold">Kho</th>
                <th className="px-4 py-3 font-semibold">Lý do</th>
                <th className="px-4 py-3 font-semibold">Hoàn dự kiến</th>
                <th className="px-4 py-3 font-semibold">Trạng thái</th>
                <th className="px-4 py-3 font-semibold">Xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {returns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                    Chưa có yêu cầu đổi / trả nào.
                  </td>
                </tr>
              ) : (
                returns.map((ret) => (
                  <tr key={ret.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold">{ret.order_code}</p>
                      <p className="text-[11px] text-stone-500">{formatDate(ret.created_at)}</p>
                    </td>
                    <td className="px-4 py-3 font-mono">{ret.warehouse_code}</td>
                    <td className="max-w-xs px-4 py-3 text-stone-700">
                      <p>{ret.reason}</p>
                      {ret.is_defective ? (
                        <span className="mt-1 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                          Hàng lỗi
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums">
                      {formatVnd(ret.refund_vnd)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium">
                        {RETURN_STATUS_LABELS[ret.status] ?? ret.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {ret.status === "REQUESTED" ? (
                          <>
                            <button
                              type="button"
                              disabled={busyId === ret.id}
                              onClick={() => void handleReviewReturn(ret.id, "APPROVE")}
                              className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-600 disabled:opacity-50"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                              Duyệt
                            </button>
                            <button
                              type="button"
                              disabled={busyId === ret.id}
                              onClick={() => void handleReviewReturn(ret.id, "REJECT")}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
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
                            className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                          >
                            Hoàn tất hoàn tiền
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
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
            Trang {page} / {totalPages}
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
    </div>
  );
}
