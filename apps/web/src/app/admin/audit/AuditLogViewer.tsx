"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react";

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

const COMMON_ACTIONS = [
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
  "AFFILIATE_PARTNER_CREATED",
  "ANOMALY_ALERT_CONFIRMED",
  "ANOMALY_ALERT_FALSE_POSITIVE",
] as const;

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

export function AuditLogViewer() {
  const [items, setItems] = useState<AuditEventItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [action, setAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ page: String(page), page_size: "20" });
    if (action) qs.set("action", action);

    try {
      const res = await fetch(`/api/backend/api/v1/admin/audit-events?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải nhật ký kiểm toán.");
        return;
      }
      const data = (await res.json()) as {
        items: AuditEventItem[];
        total: number;
        total_pages: number;
      };
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(Math.max(1, data.total_pages ?? 1));
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, [page, action]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadEvents(), 0);
    return () => window.clearTimeout(timer);
  }, [loadEvents]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3">
        <select
          aria-label="Lọc hành động"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
          className="min-h-[38px] rounded-lg border border-stone-200 bg-white px-3 text-xs"
        >
          {COMMON_ACTIONS.map((act) => (
            <option key={act || "ALL"} value={act}>
              {act || "Tất cả hành động"}
            </option>
          ))}
        </select>
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Chuỗi băm SHA-256 ({total} bản ghi)
        </span>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-stone-200 bg-white" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Thời gian</th>
                <th className="px-4 py-3 font-semibold">Hành động</th>
                <th className="px-4 py-3 font-semibold">Đối tượng</th>
                <th className="px-4 py-3 font-semibold">Chi tiết</th>
                <th className="px-4 py-3 font-semibold">Event Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-stone-500">
                    Chưa có bản ghi kiểm toán nào.
                  </td>
                </tr>
              ) : (
                items.map((ev) => (
                  <tr key={ev.id} className="align-top hover:bg-stone-50/70">
                    <td className="px-4 py-3 whitespace-nowrap text-stone-600">
                      {formatDate(ev.created_at)}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-stone-900">
                      {ev.action}
                    </td>
                    <td className="px-4 py-3 text-stone-600">
                      {ev.entity_type}
                      {ev.entity_id ? (
                        <span className="block font-mono text-[10px] text-stone-400">
                          {ev.entity_id.slice(0, 8)}…
                        </span>
                      ) : null}
                    </td>
                    <td className="max-w-xs px-4 py-3 font-mono text-[10px] text-stone-600">
                      {JSON.stringify(ev.payload)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[10px] text-emerald-700">
                      {ev.event_hash.slice(0, 14)}…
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
