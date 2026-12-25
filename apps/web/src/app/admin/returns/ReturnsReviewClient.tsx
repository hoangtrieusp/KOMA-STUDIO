"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, RefreshCw, XCircle } from "lucide-react";
import { formatVnd } from "@/lib/format";

interface AdminReturnItem {
  id: string;
  order_id: string;
  order_code: string;
  order_total_vnd: number;
  branch_warehouse_id: string;
  warehouse_code: string;
  type: string;
  status: string;
  is_defective: boolean;
  refund_vnd: number;
  reason: string;
  created_at: string;
}

interface AdminReturnListResponse {
  items: AdminReturnItem[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "REQUESTED", label: "Chờ duyệt" },
  { value: "APPROVED", label: "Đã duyệt" },
  { value: "COMPLETED", label: "Đã hoàn tất" },
  { value: "REJECTED", label: "Đã từ chối" },
] as const;

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  REQUESTED: { label: "Chờ duyệt", className: "bg-amber-50 text-amber-800 border-amber-200" },
  APPROVED: { label: "Đã duyệt", className: "bg-blue-50 text-blue-800 border-blue-200" },
  COMPLETED: { label: "Đã hoàn tất", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  REJECTED: { label: "Đã từ chối", className: "bg-red-50 text-red-700 border-red-200" },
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

export function ReturnsReviewClient() {
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminReturnListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});

  const loadReturns = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ page: String(page), page_size: "20" });
    if (statusFilter) qs.set("status", statusFilter);
    try {
      const res = await fetch(`/api/backend/api/v1/admin/returns?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải danh sách yêu cầu đổi trả lúc này.");
        return;
      }
      setData((await res.json()) as AdminReturnListResponse);
    } catch {
      setError("Không thể kết nối máy chủ quản trị.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadReturns(), 0);
    return () => window.clearTimeout(timer);
  }, [loadReturns]);

  async function handleReview(returnId: string, decision: "APPROVE" | "REJECT" | "COMPLETE") {
    setBusyId(returnId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/admin/returns/${encodeURIComponent(returnId)}/review`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            decision,
            note: noteById[returnId]?.trim() || null,
          }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
          detail?: string;
        } | null;
        setError(body?.message ?? body?.detail ?? "Không thể cập nhật trạng thái phiếu đổi trả.");
        return;
      }
      const actionText =
        decision === "APPROVE"
          ? "Đã phê duyệt phiếu đổi trả."
          : decision === "REJECT"
            ? "Đã từ chối phiếu đổi trả."
            : "Đã hoàn tất phiếu đổi trả & đồng bộ tồn kho.";
      setNotice(actionText);
      await loadReturns();
    } catch {
      setError("Lỗi kết nối khi duyệt phiếu đổi trả.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value || "ALL"}
              type="button"
              onClick={() => {
                setStatusFilter(opt.value);
                setPage(1);
              }}
              className={`min-h-[36px] rounded-full border px-3.5 text-xs font-medium transition-colors ${
                statusFilter === opt.value
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadReturns()}
          disabled={loading}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-200 px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {notice ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          {notice}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-xl bg-stone-100" />
          ))}
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl border border-stone-200 bg-white p-8 text-center">
          <Clock className="mx-auto h-6 w-6 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-stone-700">
            Chưa có yêu cầu đổi trả nào khớp bộ lọc.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Khi khách hàng gửi yêu cầu trả hàng từ trang Tài khoản, phiếu sẽ xuất hiện tại đây để
            duyệt.
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-stone-500">
            Tổng cộng <span className="font-semibold text-stone-800 tabular-nums">{data.total}</span>{" "}
            phiếu đổi trả
          </p>
          <div className="space-y-3">
            {data.items.map((item) => {
              const badge = STATUS_BADGE[item.status] ?? {
                label: item.status,
                className: "bg-stone-100 text-stone-700 border-stone-200",
              };
              const isBusy = busyId === item.id;
              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-stone-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-stone-950">
                          {item.order_code}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="rounded bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                          {item.warehouse_code}
                        </span>
                        {item.is_defective ? (
                          <span className="rounded bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                            Hàng lỗi / hư hỏng
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-xs text-stone-700">
                        <span className="font-medium text-stone-900">Lý do:</span> {item.reason}
                      </p>
                      <p className="mt-1 text-[11px] text-stone-500">
                        Tạo lúc {formatDate(item.created_at)} · Loại: {item.type}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-stone-500">Hoàn dự kiến</p>
                      <p className="text-sm font-semibold text-stone-950 tabular-nums">
                        {formatVnd(item.refund_vnd)}
                      </p>
                      <p className="text-[11px] text-stone-400 tabular-nums">
                        Đơn gốc: {formatVnd(item.order_total_vnd)}
                      </p>
                    </div>
                  </div>

                  {item.status === "REQUESTED" || item.status === "APPROVED" ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
                      <input
                        value={noteById[item.id] ?? ""}
                        onChange={(e) =>
                          setNoteById((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Ghi chú duyệt (tuỳ chọn)…"
                        className="min-h-[36px] min-w-[200px] flex-1 rounded-lg border border-stone-200 px-3 text-xs focus:border-stone-900 focus:outline-none"
                      />
                      {item.status === "REQUESTED" ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReview(item.id, "APPROVE")}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Phê duyệt
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReview(item.id, "REJECT")}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Từ chối
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(item.id, "COMPLETE")}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Hoàn tất & nhập kho
                        </button>
                      )}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          {data.total_pages > 1 ? (
            <div className="flex items-center justify-between pt-2 text-xs text-stone-600">
              <span>
                Trang {data.page} / {data.total_pages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[36px] rounded-lg border border-stone-200 px-3 hover:bg-stone-100 disabled:opacity-40"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  disabled={page >= data.total_pages}
                  onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
                  className="min-h-[36px] rounded-lg border border-stone-200 px-3 hover:bg-stone-100 disabled:opacity-40"
                >
                  Trang sau
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
