"use client";

import { useCallback, useEffect, useState } from "react";

interface QcAlert {
  product_id: string;
  product_name?: string | null;
  aspect_key: string;
  n_active: number;
  n_neg: number;
  n_neu: number;
  n_pos: number;
  eb_neg_rate: number;
  qc_alert_level: string;
  updated_at: string;
}

interface QcAlertListResponse {
  items: QcAlert[];
  total: number;
}

const ASPECT_LABELS: Record<string, string> = {
  chat_lieu: "Chất liệu",
  kieu_dang: "Kiểu dáng",
  kich_co: "Kích cỡ",
  gia_ca: "Giá cả",
  dich_vu: "Dịch vụ",
};

const LEVEL_TONE: Record<string, string> = {
  CRITICAL: "border-red-200 bg-red-100 text-red-800",
  HIGH: "border-orange-200 bg-orange-100 text-orange-800",
  MEDIUM: "border-amber-200 bg-amber-100 text-amber-800",
  LOW: "border-stone-200 bg-stone-100 text-stone-700",
};

export function QcAlertList() {
  const [data, setData] = useState<QcAlertListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/backend/api/v1/admin/qc-alerts", {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        setError("Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.");
        return;
      }
      if (!res.ok) {
        setError("Không tải được dữ liệu QC.");
        return;
      }
      setData((await res.json()) as QcAlertListResponse);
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

  if (loading) return <p className="text-sm text-stone-500">Đang tải dữ liệu QC…</p>;

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {!data || data.items.length === 0 ? (
        <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Chưa có khía cạnh nào cần cảnh báo chất lượng.
        </p>
      ) : (
        <ul className="space-y-2">
          {data.items.map((alert) => {
            const negRate = Math.round(alert.eb_neg_rate * 100);
            return (
              <li
                key={`${alert.product_id}-${alert.aspect_key}`}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-4"
              >
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    LEVEL_TONE[alert.qc_alert_level] ?? LEVEL_TONE.LOW
                  }`}
                >
                  {alert.qc_alert_level}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {alert.product_name ?? alert.product_id}
                    <span className="ml-2 text-xs text-stone-500">
                      · {ASPECT_LABELS[alert.aspect_key] ?? alert.aspect_key}
                    </span>
                  </p>
                  <p className="text-xs text-stone-500">
                    {alert.n_active} đánh giá · {alert.n_neg} tiêu cực · {alert.n_neu} trung tính ·{" "}
                    {alert.n_pos} tích cực
                  </p>
                </div>
                <div className="w-40">
                  <div className="flex justify-between text-[11px] text-stone-500">
                    <span>Tỷ lệ tiêu cực</span>
                    <span className="font-semibold text-red-700 tabular-nums">{negRate}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-200">
                    <div className="h-full bg-red-500" style={{ width: `${Math.min(100, negRate)}%` }} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
