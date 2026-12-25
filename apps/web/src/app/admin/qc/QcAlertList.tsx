"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";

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

const LEVEL_META: Record<string, { label: string; tone: string }> = {
  CRITICAL: {
    label: "Cần xử lý ngay",
    tone: "border-red-200 bg-red-100 text-red-800",
  },
  HIGH: {
    label: "Cảnh báo cao",
    tone: "border-orange-200 bg-orange-100 text-orange-800",
  },
  MEDIUM: {
    label: "Cần kiểm tra",
    tone: "border-amber-200 bg-amber-100 text-amber-800",
  },
  LOW: {
    label: "Theo dõi",
    tone: "border-stone-200 bg-stone-100 text-stone-700",
  },
};

export function QcAlertList() {
  const [data, setData] = useState<QcAlertListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [aspectFilter, setAspectFilter] = useState("ALL");
  const [levelFilter, setLevelFilter] = useState("ALL");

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
        setError("Không tải được dữ liệu cảnh báo chất lượng.");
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

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((alert) => {
      if (aspectFilter !== "ALL" && alert.aspect_key !== aspectFilter) return false;
      if (levelFilter !== "ALL" && alert.qc_alert_level !== levelFilter) return false;
      if (q) {
        const name = (alert.product_name ?? alert.product_id).toLowerCase();
        const aspect = (ASPECT_LABELS[alert.aspect_key] ?? alert.aspect_key).toLowerCase();
        if (!name.includes(q) && !aspect.includes(q)) return false;
      }
      return true;
    });
  }, [data, searchQuery, aspectFilter, levelFilter]);

  if (loading) return <p className="text-sm text-stone-500">Đang tải dữ liệu cảnh báo chất lượng…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-stone-200 bg-white p-3.5">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên sản phẩm..."
            className="min-h-[36px] w-56 rounded-lg border border-stone-200 bg-stone-50/70 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-400 focus:bg-white focus:outline-none"
          />
        </label>

        <select
          aria-label="Lọc theo khía cạnh"
          value={aspectFilter}
          onChange={(e) => setAspectFilter(e.target.value)}
          className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2.5 text-xs text-stone-800"
        >
          <option value="ALL">Tất cả khía cạnh</option>
          {Object.entries(ASPECT_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo mức độ"
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value)}
          className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2.5 text-xs text-stone-800"
        >
          <option value="ALL">Tất cả mức độ</option>
          {Object.entries(LEVEL_META).map(([key, meta]) => (
            <option key={key} value={key}>
              {meta.label}
            </option>
          ))}
        </select>

        <span className="ml-auto text-xs text-stone-500">
          {filteredItems.length} cảnh báo
        </span>
      </div>

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {filteredItems.length === 0 ? (
        <p className="rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Không có cảnh báo chất lượng nào khớp bộ lọc hiện tại.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {filteredItems.map((alert) => {
            const negRate = Math.round(alert.eb_neg_rate * 100);
            const levelMeta = LEVEL_META[alert.qc_alert_level] ?? LEVEL_META.LOW;
            return (
              <li
                key={`${alert.product_id}-${alert.aspect_key}`}
                className="flex flex-wrap items-center gap-4 rounded-xl border border-stone-200 bg-white p-4"
              >
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${levelMeta.tone}`}
                >
                  {levelMeta.label}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-stone-900">
                    {alert.product_name ?? alert.product_id}
                    <span className="ml-2 text-xs font-normal text-stone-500">
                      · {ASPECT_LABELS[alert.aspect_key] ?? alert.aspect_key}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {alert.n_active} đánh giá · {alert.n_neg} tiêu cực · {alert.n_neu} trung tính ·{" "}
                    {alert.n_pos} tích cực
                  </p>
                </div>

                <div className="w-36">
                  <div className="flex justify-between text-[11px] text-stone-500">
                    <span>Tỷ lệ tiêu cực</span>
                    <span className="font-semibold text-red-700 tabular-nums">{negRate}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-200">
                    <div
                      className="h-full bg-red-500"
                      style={{ width: `${Math.min(100, negRate)}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href="/admin/analytics?tab=voc"
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-800 hover:bg-stone-100"
                  >
                    Xem góp ý
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/admin/products"
                    className="inline-flex min-h-[32px] items-center rounded-lg bg-stone-900 px-2.5 text-xs font-medium text-white hover:bg-stone-800"
                  >
                    Rà soát sản phẩm
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
