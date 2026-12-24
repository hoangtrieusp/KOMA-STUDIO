"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ShieldAlert, ShieldX } from "lucide-react";
import { formatVnd } from "@/lib/format";

/*
 * Local shapes mirroring `/api/v1/admin/anomaly-alerts` (see origin/sv2 OpenAPI).
 * The `@koma/contracts` on this branch has not generated these admin schemas yet.
 */

interface AnomalyAlert {
  id: string;
  short_id?: string | null;
  entity_type: string;
  anomaly_type: string;
  severity: string;
  score: number;
  status: string;
  scored_at: string;
  order_code?: string | null;
  order_total_vnd?: number | null;
  order_channel?: string | null;
  warehouse_code?: string | null;
  model_version?: string | null;
  explanation_json: Record<string, unknown>;
}

interface AnomalyAlertList {
  items: AnomalyAlert[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

const SEVERITY_TONE: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800 border-red-200",
  HIGH: "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM: "bg-amber-100 text-amber-800 border-amber-200",
  LOW: "bg-stone-100 text-stone-700 border-stone-200",
};

function explanationEntries(explanation: Record<string, unknown>): [string, unknown][] {
  const contrib = explanation.feature_contributions;
  if (contrib && typeof contrib === "object" && !Array.isArray(contrib)) {
    return Object.entries(contrib as Record<string, unknown>);
  }
  return Object.entries(explanation).filter(([key]) => key !== "feature_contributions");
}

export function FraudQueue({ canTriage }: { canTriage: boolean }) {
  const [data, setData] = useState<AnomalyAlertList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/backend/api/v1/admin/anomaly-alerts?status=OPEN&page_size=20", {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        setError("Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.");
        return;
      }
      if (!res.ok) {
        setError("Không tải được danh sách cảnh báo.");
        return;
      }
      setData((await res.json()) as AnomalyAlertList);
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function handleTriage(alertId: string, status: "CONFIRMED" | "FALSE_POSITIVE") {
    setBusyId(alertId);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/admin/anomaly-alerts/${encodeURIComponent(alertId)}/triage`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ status }),
        },
      );
      if (!res.ok) {
        setError("Không thể cập nhật cảnh báo. Vui lòng thử lại.");
        return;
      }
      setData((prev) =>
        prev ? { ...prev, items: prev.items.filter((a) => a.id !== alertId) } : prev,
      );
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <p className="text-sm text-stone-500">Đang tải cảnh báo…</p>;
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {!data || data.items.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Không có cảnh báo mới cần duyệt.
        </p>
      ) : (
        <ul className="space-y-2">
          {data.items.map((alert) => {
            const expanded = expandedId === alert.id;
            const entries = explanationEntries(alert.explanation_json ?? {});
            return (
              <li key={alert.id} className="rounded-lg border border-stone-200 bg-white">
                <div className="flex flex-wrap items-center gap-3 p-4">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      SEVERITY_TONE[alert.severity] ?? SEVERITY_TONE.LOW
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {alert.severity}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {alert.anomaly_type}
                      {alert.order_code ? (
                        <span className="ml-2 font-mono text-xs text-stone-500">
                          {alert.order_code}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-stone-500">
                      Điểm rủi ro {(alert.score * 100).toFixed(0)}% · {alert.warehouse_code ?? "Toàn hệ thống"}
                      {typeof alert.order_total_vnd === "number"
                        ? ` · ${formatVnd(alert.order_total_vnd)}`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : alert.id)}
                    className="min-h-[36px] rounded-lg border border-stone-200 px-3 text-xs font-medium hover:bg-stone-100"
                  >
                    {expanded ? "Ẩn XAI" : "Xem XAI"}
                  </button>
                  {canTriage ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === alert.id}
                        onClick={() => void handleTriage(alert.id, "CONFIRMED")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-red-700 px-3 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        disabled={busyId === alert.id}
                        onClick={() => void handleTriage(alert.id, "FALSE_POSITIVE")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-300 px-3 text-xs font-medium hover:bg-stone-100 disabled:opacity-50"
                      >
                        <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
                        Báo động giả
                      </button>
                    </>
                  ) : null}
                </div>

                {expanded ? (
                  <div className="border-t border-stone-100 bg-stone-50/60 p-4">
                    <p className="text-[11px] font-semibold tracking-wide text-stone-500 uppercase">
                      Yếu tố ảnh hưởng (XAI Saabas)
                    </p>
                    {entries.length === 0 ? (
                      <p className="mt-1 text-xs text-stone-500">Không có dữ liệu giải thích.</p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-xs">
                        {entries.map(([feature, value]) => {
                          const numeric = typeof value === "number" ? value : null;
                          return (
                            <li key={feature} className="flex items-center gap-2">
                              <span className="w-48 truncate font-mono text-stone-600">{feature}</span>
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                                <span
                                  className={`block h-full ${numeric !== null && numeric < 0 ? "bg-emerald-500" : "bg-red-500"}`}
                                  style={{
                                    width: `${Math.min(100, Math.abs(numeric ?? 0) * 100)}%`,
                                  }}
                                />
                              </span>
                              <span className="w-16 text-right tabular-nums text-stone-500">
                                {numeric !== null ? numeric.toFixed(3) : String(value)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
