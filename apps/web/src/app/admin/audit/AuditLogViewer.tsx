"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

interface AuditEventItem {
  id: string;
  actor_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  payload: Record<string, unknown>;
  prev_hash: string;
  event_hash: string;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  ORDER_STATUS_UPDATED: "Cập nhật trạng thái đơn",
  RETURN_APPROVE: "Duyệt yêu cầu đổi / trả",
  RETURN_REJECT: "Từ chối yêu cầu đổi / trả",
  RETURN_COMPLETE: "Hoàn tất đổi / trả & hoàn tiền",
  PRODUCT_CREATED: "Tạo sản phẩm mới",
  PRODUCT_UPDATED: "Cập nhật thông tin sản phẩm",
  VARIANT_CREATED: "Thêm biến thể SKU",
  VARIANT_UPDATED: "Cập nhật giá / trạng thái SKU",
  VOUCHER_CREATED: "Tạo mã giảm giá",
  VOUCHER_STATUS_UPDATED: "Bật / tạm dừng mã giảm giá",
  AFFILIATE_PARTNER_CREATED: "Thêm đối tác tiếp thị",
  AFFILIATE_STATUS_UPDATED: "Bật / tạm dừng đối tác tiếp thị",
  POST_PURCHASE_NOTIFICATION_SENT: "Gửi tin nhắn chăm sóc sau mua",
  ANOMALY_ALERT_CONFIRMED: "Xác nhận cảnh báo rủi ro",
  ANOMALY_ALERT_FALSE_POSITIVE: "Đánh dấu báo động giả",
  STOCK_TRANSFER_CREATED: "Tạo phiếu điều chuyển kho",
  STOCK_TRANSFER_DISPATCHED: "Xuất kho điều chuyển",
  STOCK_TRANSFER_RECEIVED: "Nhận hàng điều chuyển",
  INVENTORY_ADJUSTED: "Điều chỉnh kiểm kê tồn kho",
};

const FILTER_ACTIONS = [
  "",
  "ORDER_STATUS_UPDATED",
  "RETURN_APPROVE",
  "RETURN_REJECT",
  "RETURN_COMPLETE",
  "PRODUCT_CREATED",
  "PRODUCT_UPDATED",
  "VARIANT_CREATED",
  "VARIANT_UPDATED",
  "VOUCHER_CREATED",
  "VOUCHER_STATUS_UPDATED",
  "AFFILIATE_PARTNER_CREATED",
  "AFFILIATE_STATUS_UPDATED",
  "POST_PURCHASE_NOTIFICATION_SENT",
  "ANOMALY_ALERT_CONFIRMED",
  "ANOMALY_ALERT_FALSE_POSITIVE",
] as const;

const ENTITY_LABELS: Record<string, string> = {
  order: "Đơn hàng",
  return_exchange: "Yêu cầu đổi / trả",
  product: "Sản phẩm",
  product_variant: "Biến thể SKU",
  voucher: "Mã giảm giá",
  affiliate_partner: "Đối tác tiếp thị",
  anomaly_alert: "Cảnh báo rủi ro",
  stock_transfer: "Phiếu điều chuyển",
  inventory_balance: "Tồn kho",
};

const PAYLOAD_KEY_LABELS: Record<string, string> = {
  order_code: "Mã đơn",
  status: "Trạng thái",
  from_status: "Từ",
  to_status: "Sang",
  payment_status: "Thanh toán",
  code: "Mã",
  sku: "SKU",
  spu_code: "SPU",
  is_active: "Mở bán",
  decision: "Quyết định",
  refund_vnd: "Hoàn tiền",
  channel: "Kênh",
  trigger: "Kịch bản",
  note: "Ghi chú",
  sale_price_vnd: "Giá bán",
  unit_cost_vnd: "Giá vốn",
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
    second: "2-digit",
  }).format(d);
}

function formatPayloadValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number" && key.endsWith("_vnd")) {
    return `${Math.round(value).toLocaleString("vi-VN")} ₫`;
  }
  const str = String(value);
  return str.length > 48 ? `${str.slice(0, 48)}…` : str;
}

function summarizePayload(payload: Record<string, unknown>): Array<{ label: string; value: string }> {
  return Object.entries(payload)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .slice(0, 5)
    .map(([k, v]) => ({
      label: PAYLOAD_KEY_LABELS[k] ?? k.replace(/_/g, " "),
      value: formatPayloadValue(k, v),
    }));
}

export function AuditLogViewer() {
  const [items, setItems] = useState<AuditEventItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [action, setAction] = useState("");
  const [showProof, setShowProof] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ page: String(page), page_size: "20" });
    if (action) qs.set("action", action);

    fetch(`/api/backend/api/v1/admin/audit-events?${qs.toString()}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Không thể tải lịch sử thao tác.");
        return (await res.json()) as {
          items: AuditEventItem[];
          total: number;
          total_pages: number;
        };
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setItems(data.items ?? []);
          setTotal(data.total ?? 0);
          setTotalPages(Math.max(1, data.total_pages ?? 1));
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error && err.message ? err.message : "Không thể kết nối máy chủ.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [page, action, reloadKey]);

  const triggerReload = useCallback(() => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  }, []);

  function handleExportCsv() {
    if (items.length === 0) return;
    const headers = ["Thời gian", "Thao tác", "Phân hệ", "Chi tiết", "Xác thực toàn vẹn"];
    const rows = items.map((ev) => [
      formatDate(ev.created_at),
      ACTION_LABELS[ev.action] ?? ev.action,
      ENTITY_LABELS[ev.entity_type] ?? ev.entity_type,
      summarizePayload(ev.payload)
        .map((p) => `${p.label}: ${p.value}`)
        .join(" | "),
      ev.event_hash.slice(0, 16),
    ]);
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `koma-lich-su-thao-tac-trang-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-stone-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Lọc theo loại thao tác"
            value={action}
            onChange={(e) => {
              setRefreshing(true);
              setAction(e.target.value);
              setPage(1);
            }}
            className="min-h-[36px] rounded-xl border border-stone-200 bg-white px-3 text-xs text-stone-800"
          >
            {FILTER_ACTIONS.map((act) => (
              <option key={act || "ALL"} value={act}>
                {act ? (ACTION_LABELS[act] ?? act) : "Tất cả thao tác"}
              </option>
            ))}
          </select>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Đã xác thực toàn vẹn · {total.toLocaleString("vi-VN")} bản ghi
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowProof((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100"
          >
            {showProof ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                Ẩn mã xác thực
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Hiện mã xác thực
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={items.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Xuất CSV đối soát
          </button>

          <button
            type="button"
            onClick={triggerReload}
            disabled={refreshing}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Làm mới
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          {error}
        </p>
      ) : null}

      {loading && items.length === 0 ? (
        <div className="h-48 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Thời gian</th>
                <th className="px-4 py-3 font-semibold">Thao tác</th>
                <th className="px-4 py-3 font-semibold">Phân hệ</th>
                <th className="px-4 py-3 font-semibold">Chi tiết thay đổi</th>
                {showProof ? <th className="px-4 py-3 font-semibold">Mã xác thực</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={showProof ? 5 : 4} className="px-4 py-8 text-center text-stone-500">
                    Chưa có lịch sử thao tác nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                items.map((ev) => {
                  const summary = summarizePayload(ev.payload ?? {});
                  return (
                    <tr key={ev.id} className="align-top hover:bg-stone-50/70">
                      <td className="px-4 py-3 whitespace-nowrap text-stone-600 tabular-nums">
                        {formatDate(ev.created_at)}
                      </td>
                      <td className="px-4 py-3 font-medium text-stone-900">
                        {ACTION_LABELS[ev.action] ?? ev.action}
                      </td>
                      <td className="px-4 py-3 text-stone-600">
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                          {ENTITY_LABELS[ev.entity_type] ?? ev.entity_type}
                        </span>
                      </td>
                      <td className="max-w-md px-4 py-3">
                        {summary.length === 0 ? (
                          <span className="text-stone-400">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {summary.map((entry) => (
                              <span
                                key={entry.label}
                                className="inline-flex rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-700"
                              >
                                <span className="text-stone-500">{entry.label}:</span>&nbsp;
                                <span className="font-medium text-stone-900">{entry.value}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      {showProof ? (
                        <td className="px-4 py-3 font-mono text-[11px] text-emerald-700">
                          {ev.event_hash.slice(0, 14)}…
                        </td>
                      ) : null}
                    </tr>
                  );
                })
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
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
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
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium disabled:opacity-40"
          >
            Sau
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
