"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, RefreshCw, Search } from "lucide-react";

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

const ASPECT_ACTION_HINT: Record<string, string> = {
  chat_lieu: "Rà soát lô vải, định lượng GSM và phản hồi co rút / xù lông với xưởng may.",
  kieu_dang: "Đối chiếu ảnh chụp sản phẩm trên web với phom thực tế tại kho.",
  kich_co: "Kiểm tra lại bảng quy đổi kích cỡ (S/M/L/XL) và sai số cắt may.",
  gia_ca: "Đánh giá lại mức giá bán, giá niêm yết hoặc chương trình ưu đãi kèm theo.",
  dich_vu: "Kiểm tra quy trình đóng gói, giao hàng và thái độ hỗ trợ sau mua.",
};

const LEVEL_META: Record<string, { label: string; tone: string }> = {
  CRITICAL: {
    label: "Cần xử lý ngay",
    tone: "border-rose-200 bg-rose-100 text-rose-800",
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

function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function QcAlertList() {
  const [data, setData] = useState<QcAlertListResponse | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [aspectFilter, setAspectFilter] = useState("ALL");
  const [levelFilter, setLevelFilter] = useState("ALL");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/backend/api/v1/admin/qc-alerts", {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          throw new Error("Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.");
        }
        if (!res.ok) {
          throw new Error("Không tải được dữ liệu cảnh báo chất lượng.");
        }
        return (await res.json()) as QcAlertListResponse;
      })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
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
  }, [reloadKey]);

  const triggerReload = useCallback(() => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  }, []);

  const allItems = useMemo(() => data?.items ?? [], [data]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((alert) => {
      if (aspectFilter !== "ALL" && alert.aspect_key !== aspectFilter) return false;
      if (levelFilter !== "ALL" && alert.qc_alert_level !== levelFilter) return false;
      if (q) {
        const name = (alert.product_name ?? alert.product_id).toLowerCase();
        const aspect = (ASPECT_LABELS[alert.aspect_key] ?? alert.aspect_key).toLowerCase();
        if (!name.includes(q) && !aspect.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, searchQuery, aspectFilter, levelFilter]);

  function handleExportCsv() {
    if (filteredItems.length === 0) return;
    const headers = [
      "Sản phẩm",
      "Khía cạnh",
      "Mức độ cảnh báo",
      "Tỷ lệ tiêu cực (%)",
      "Tổng đánh giá",
      "Tiêu cực",
      "Trung tính",
      "Tích cực",
      "Khuyến nghị xử lý",
      "Cập nhật",
    ];
    const rows = filteredItems.map((a) => [
      a.product_name ?? a.product_id,
      ASPECT_LABELS[a.aspect_key] ?? a.aspect_key,
      LEVEL_META[a.qc_alert_level]?.label ?? a.qc_alert_level,
      String(Math.round(a.eb_neg_rate * 100)),
      String(a.n_active),
      String(a.n_neg),
      String(a.n_neu),
      String(a.n_pos),
      ASPECT_ACTION_HINT[a.aspect_key] ?? "",
      formatShortDate(a.updated_at),
    ]);
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "koma-canh-bao-chat-luong-qc.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const highCount = allItems.filter(
    (a) => a.qc_alert_level === "HIGH" || a.qc_alert_level === "CRITICAL",
  ).length;
  const mediumCount = allItems.filter((a) => a.qc_alert_level === "MEDIUM").length;
  const totalNegReviews = allItems.reduce((acc, a) => acc + a.n_neg, 0);

  if (loading && !data) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-stone-200 bg-white" />
          ))}
        </div>
        <div className="h-44 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Tổng cảnh báo QC</p>
          <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">{allItems.length}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Cảnh báo cao</p>
          <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">{highCount}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Cần kiểm tra</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{mediumCount}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Lượt góp ý tiêu cực</p>
          <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
            {totalNegReviews.toLocaleString("vi-VN")}
          </p>
        </div>
      </div>

      {/* Filter & Export Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-stone-200 bg-white p-3.5">
        <label className="relative flex min-w-[200px] flex-1 items-center">
          <Search
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-stone-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên sản phẩm hoặc khía cạnh…"
            className="min-h-[36px] w-full rounded-xl border border-stone-200 bg-stone-50/70 pr-3 pl-8 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none"
          />
        </label>

        <select
          aria-label="Lọc theo khía cạnh"
          value={aspectFilter}
          onChange={(e) => setAspectFilter(e.target.value)}
          className="min-h-[36px] rounded-xl border border-stone-200 bg-white px-2.5 text-xs text-stone-800"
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
          className="min-h-[36px] rounded-xl border border-stone-200 bg-white px-2.5 text-xs text-stone-800"
        >
          <option value="ALL">Tất cả mức độ</option>
          {Object.entries(LEVEL_META).map(([key, meta]) => (
            <option key={key} value={key}>
              {meta.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredItems.length === 0}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Xuất CSV gửi xưởng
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

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          {error}
        </p>
      ) : null}

      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="text-sm font-medium text-stone-800">
            Không có cảnh báo chất lượng nào khớp bộ lọc hiện tại.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Các mẫu sản phẩm đều nằm trong ngưỡng phản hồi tích cực cho phép.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {filteredItems.map((alert) => {
            const negRate = Math.round(alert.eb_neg_rate * 100);
            const totalReviews = Math.max(1, alert.n_neg + alert.n_neu + alert.n_pos);
            const negShare = (alert.n_neg / totalReviews) * 100;
            const neuShare = (alert.n_neu / totalReviews) * 100;
            const posShare = (alert.n_pos / totalReviews) * 100;
            const levelMeta = LEVEL_META[alert.qc_alert_level] ?? LEVEL_META.LOW;
            const hint = ASPECT_ACTION_HINT[alert.aspect_key];

            return (
              <li
                key={`${alert.product_id}-${alert.aspect_key}`}
                className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${levelMeta.tone}`}
                      >
                        {levelMeta.label}
                      </span>
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
                        {ASPECT_LABELS[alert.aspect_key] ?? alert.aspect_key}
                      </span>
                      {alert.updated_at ? (
                        <span className="text-[11px] text-stone-400">
                          Cập nhật {formatShortDate(alert.updated_at)}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-sm font-semibold text-stone-900">
                      {alert.product_name ?? alert.product_id}
                    </p>
                    {hint ? <p className="text-xs text-stone-600">{hint}</p> : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/admin/analytics?tab=voc"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
                    >
                      Xem góp ý
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                    <Link
                      href="/admin/products"
                      className="inline-flex min-h-[34px] items-center rounded-lg bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-800"
                    >
                      Rà soát sản phẩm
                    </Link>
                  </div>
                </div>

                {/* 3-Color Sentiment Distribution Bar */}
                <div className="space-y-1.5 border-t border-stone-100 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className="text-stone-600">
                      {alert.n_active} đánh giá: <strong className="text-rose-700">{alert.n_neg} tiêu cực</strong> ·{" "}
                      <span className="text-stone-600">{alert.n_neu} trung tính</span> ·{" "}
                      <strong className="text-emerald-700">{alert.n_pos} tích cực</strong>
                    </span>
                    <span className="font-semibold text-rose-700">
                      Tỷ lệ tiêu cực chuẩn hóa: {negRate}%
                    </span>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full bg-rose-500" style={{ width: `${negShare}%` }} />
                    <div className="h-full bg-stone-300" style={{ width: `${neuShare}%` }} />
                    <div className="h-full bg-emerald-500" style={{ width: `${posShare}%` }} />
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
