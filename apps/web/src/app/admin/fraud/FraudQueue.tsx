"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldX,
} from "lucide-react";
import { formatVnd } from "@/lib/format";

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

const SEVERITY_META: Record<string, { label: string; tone: string }> = {
  CRITICAL: { label: "Nghiêm trọng", tone: "bg-rose-100 text-rose-800 border-rose-200" },
  HIGH: { label: "Rủi ro cao", tone: "bg-orange-100 text-orange-800 border-orange-200" },
  MEDIUM: { label: "Cần kiểm tra", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  LOW: { label: "Theo dõi", tone: "bg-stone-100 text-stone-700 border-stone-200" },
};

const ANOMALY_META: Record<string, { label: string; guidance: string }> = {
  suspicious_login_burst: {
    label: "Đăng nhập bất thường liên tiếp",
    guidance:
      "Kiểm tra lịch sử đăng nhập và khóa tạm thời tài khoản nếu phát hiện truy cập trái phép.",
  },
  cod_refusal_ring: {
    label: "Nghi vấn nhóm bom hàng COD",
    guidance:
      "Đối chiếu số điện thoại, địa chỉ nhận và lịch sử hoàn đơn; gọi xác nhận hoặc yêu cầu đặt cọc trước khi giao.",
  },
  abnormal_cancel_spike: {
    label: "Hủy đơn tăng đột biến",
    guidance:
      "Kiểm tra nguyên nhân hủy đơn (tồn kho, giao chậm hoặc đặt ảo) và đối soát đơn hàng liên quan.",
  },
  click_fraud_affiliate: {
    label: "Nghi vấn gian lận lượt nhấn tiếp thị",
    guidance:
      "Rà soát nguồn lưu lượng đối tác và tỷ lệ chuyển đổi đơn thật trước khi đối soát hoa hồng.",
  },
  high_value_order: {
    label: "Đơn hàng giá trị cao bất thường",
    guidance:
      "Gọi xác nhận thông tin người nhận và kiểm tra trạng thái thanh toán trước khi xuất kho.",
  },
  velocity_spike: {
    label: "Tần suất đặt đơn tăng đột biến",
    guidance: "Kiểm tra dấu hiệu đặt đơn tự động, giữ tồn ảo hoặc lạm dụng mã giảm giá.",
  },
  return_abuse: {
    label: "Nghi vấn lạm dụng đổi trả",
    guidance:
      "Đối chiếu tỷ lệ hoàn trả của tài khoản và kiểm tra kỹ tình trạng sản phẩm hoàn về trước khi hoàn tiền.",
  },
  voucher_abuse: {
    label: "Nghi vấn lạm dụng mã khuyến mãi",
    guidance:
      "Kiểm tra số lượng tài khoản trùng thiết bị hoặc địa chỉ sử dụng cùng mã giảm giá.",
  },
  pos_cash_variance: {
    label: "Chênh lệch tiền mặt tại quầy",
    guidance: "Đối chiếu biên bản chốt ca, hóa đơn POS và camera tại quầy thu ngân chi nhánh.",
  },
};

const FEATURE_LABELS: Record<string, string> = {
  order_total_vnd: "Giá trị đơn hàng",
  cancel_rate_7d: "Tỷ lệ hủy đơn 7 ngày",
  cod_refusal_count: "Số lần từ chối COD",
  failed_login_count: "Số lần đăng nhập thất bại",
  orders_per_hour: "Số đơn mỗi giờ",
  return_rate_30d: "Tỷ lệ hoàn trả 30 ngày",
  voucher_reuse_count: "Số lần dùng lại mã giảm giá",
  click_to_order_ratio: "Tỷ lệ nhấn / chuyển đổi đơn",
  cash_variance_vnd: "Mức chênh lệch tiền mặt",
};

const WAREHOUSE_LABELS: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Chi nhánh Quận 1",
  "HCM-TD": "Chi nhánh Thủ Đức",
  "HN-CG": "Chi nhánh Cầu Giấy",
};

const STATUS_TABS = [
  { key: "OPEN", label: "Chờ xử lý" },
  { key: "CONFIRMED", label: "Đã xác nhận rủi ro" },
  { key: "FALSE_POSITIVE", label: "Báo động giả" },
  { key: "ALL", label: "Tất cả" },
] as const;

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Chờ xử lý",
  CONFIRMED: "Đã xác nhận rủi ro",
  FALSE_POSITIVE: "Báo động giả",
};

function getAnomalyMeta(rawType: string): { label: string; guidance: string } {
  const key = rawType.toLowerCase();
  if (ANOMALY_META[key]) return ANOMALY_META[key];
  return {
    label: "Cảnh báo giao dịch bất thường",
    guidance:
      "Kiểm tra chi tiết đơn hàng, lịch sử tài khoản và đối soát chứng từ liên quan trước khi ra quyết định.",
  };
}

function explanationEntries(explanation: Record<string, unknown>): [string, unknown][] {
  const contrib = explanation.feature_contributions;
  if (contrib && typeof contrib === "object" && !Array.isArray(contrib)) {
    return Object.entries(contrib as Record<string, unknown>);
  }
  return Object.entries(explanation).filter(([key]) => key !== "feature_contributions");
}

function formatDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FraudQueue({ canTriage }: { canTriage: boolean }) {
  const [data, setData] = useState<AnomalyAlertList | null>(null);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_TABS)[number]["key"]>("OPEN");
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ page_size: "30" });
    if (statusFilter !== "ALL") qs.set("status", statusFilter);
    if (severityFilter !== "ALL") qs.set("severity", severityFilter);

    fetch(`/api/backend/api/v1/admin/anomaly-alerts?${qs.toString()}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          throw new Error("Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.");
        }
        if (!res.ok) {
          throw new Error("Không tải được danh sách cảnh báo.");
        }
        return (await res.json()) as AnomalyAlertList;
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
  }, [statusFilter, severityFilter, reloadKey]);

  const triggerReload = useCallback(() => {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
  }, []);

  async function handleTriage(alertId: string, status: "CONFIRMED" | "FALSE_POSITIVE") {
    setBusyId(alertId);
    setError(null);
    setMessage(null);
    const note = (notesById[alertId] ?? "").trim();
    try {
      const res = await fetch(
        `/api/backend/api/v1/admin/anomaly-alerts/${encodeURIComponent(alertId)}/triage`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ status, note: note || null }),
        },
      );
      if (!res.ok) {
        setError("Không thể cập nhật cảnh báo. Vui lòng thử lại.");
        return;
      }
      setMessage(
        status === "CONFIRMED"
          ? "Đã ghi nhận kết luận xác nhận rủi ro."
          : "Đã đánh dấu cảnh báo là báo động giả.",
      );
      triggerReload();
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setBusyId(null);
    }
  }

  function handleExportCsv() {
    const items = data?.items ?? [];
    if (items.length === 0) return;
    const headers = [
      "Thời gian",
      "Mức độ",
      "Loại cảnh báo",
      "Mã đơn",
      "Chi nhánh",
      "Điểm rủi ro (%)",
      "Trạng thái",
    ];
    const rows = items.map((a) => [
      formatDate(a.scored_at),
      SEVERITY_META[a.severity]?.label ?? a.severity,
      getAnomalyMeta(a.anomaly_type).label,
      a.order_code ?? "",
      a.warehouse_code ? (WAREHOUSE_LABELS[a.warehouse_code] ?? a.warehouse_code) : "Toàn hệ thống",
      String(Math.round(a.score * 100)),
      STATUS_LABEL[a.status] ?? a.status,
    ]);
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `koma-canh-bao-rui-ro-${statusFilter.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const items = data?.items ?? [];
  const highOrCritCount = items.filter(
    (a) => a.severity === "CRITICAL" || a.severity === "HIGH",
  ).length;
  const openCount = items.filter((a) => a.status === "OPEN").length;
  const avgScorePct =
    items.length > 0
      ? Math.round((items.reduce((acc, a) => acc + a.score, 0) / items.length) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Tổng cảnh báo</p>
          <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
            {(data?.total ?? 0).toLocaleString("vi-VN")}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Mức cao / Nghiêm trọng</p>
          <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">{highOrCritCount}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Đang chờ xử lý</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{openCount}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-medium text-stone-500">Điểm rủi ro TB</p>
          <p className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">{avgScorePct}%</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-stone-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setRefreshing(true);
                  setStatusFilter(tab.key);
                }}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-colors ${
                  active
                    ? "bg-stone-900 text-white"
                    : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Lọc theo mức độ rủi ro"
            value={severityFilter}
            onChange={(e) => {
              setRefreshing(true);
              setSeverityFilter(e.target.value);
            }}
            className="min-h-[36px] rounded-xl border border-stone-200 bg-white px-2.5 text-xs text-stone-800"
          >
            <option value="ALL">Tất cả mức độ</option>
            {Object.entries(SEVERITY_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={items.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Xuất CSV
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

      {message ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
        >
          {message}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          {error}
        </p>
      ) : null}

      {loading && !data ? (
        <div className="space-y-2.5">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="text-sm font-medium text-stone-800">
            Không có cảnh báo rủi ro nào ở bộ lọc này.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Hệ thống vẫn đang giám sát tự động đơn hàng, thanh toán và mã ưu đãi.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((alert) => {
            const expanded = expandedId === alert.id;
            const entries = explanationEntries(alert.explanation_json ?? {});
            const sevMeta = SEVERITY_META[alert.severity] ?? SEVERITY_META.LOW;
            const anomalyMeta = getAnomalyMeta(alert.anomaly_type);
            const whLabel = alert.warehouse_code
              ? (WAREHOUSE_LABELS[alert.warehouse_code] ?? alert.warehouse_code)
              : "Toàn hệ thống";
            const isActionable = alert.status === "OPEN";

            return (
              <li key={alert.id} className="rounded-2xl border border-stone-200 bg-white">
                <div className="flex flex-wrap items-center gap-3 p-4">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${sevMeta.tone}`}
                  >
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {sevMeta.label}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-900">
                      {anomalyMeta.label}
                      {alert.order_code ? (
                        <span className="ml-2 font-mono text-xs font-medium text-stone-500">
                          {alert.order_code}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                      Mức rủi ro {(alert.score * 100).toFixed(0)}% · {whLabel}
                      {typeof alert.order_total_vnd === "number"
                        ? ` · ${formatVnd(alert.order_total_vnd)}`
                        : ""}{" "}
                      · {formatDate(alert.scored_at)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : alert.id)}
                    className="min-h-[34px] rounded-lg border border-stone-200 px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
                  >
                    {expanded ? "Thu gọn" : "Xem chi tiết"}
                  </button>

                  {alert.order_code ? (
                    <Link
                      href="/admin/orders"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 px-3 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      Đơn hàng
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  ) : null}

                  {canTriage && isActionable ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === alert.id}
                        onClick={() => void handleTriage(alert.id, "CONFIRMED")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-rose-700 px-3 text-xs font-medium text-white hover:bg-rose-600 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Xác nhận rủi ro
                      </button>
                      <button
                        type="button"
                        disabled={busyId === alert.id}
                        onClick={() => void handleTriage(alert.id, "FALSE_POSITIVE")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-300 px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                      >
                        <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
                        Báo động giả
                      </button>
                    </>
                  ) : null}
                </div>

                {expanded ? (
                  <div className="space-y-3 border-t border-stone-100 bg-stone-50/70 p-4">
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-950">
                      <p className="font-semibold">Hướng dẫn kiểm tra và xử lý</p>
                      <p className="mt-1 text-amber-900">{anomalyMeta.guidance}</p>
                    </div>

                    {canTriage && isActionable ? (
                      <div className="space-y-1.5">
                        <label
                          htmlFor={`note-${alert.id}`}
                          className="block text-xs font-medium text-stone-700"
                        >
                          Ghi chú kết luận xử lý (tuỳ chọn)
                        </label>
                        <input
                          id={`note-${alert.id}`}
                          value={notesById[alert.id] ?? ""}
                          onChange={(e) =>
                            setNotesById((prev) => ({ ...prev, [alert.id]: e.target.value }))
                          }
                          placeholder="VD: Đã gọi xác nhận khách đặt thật / Đã chặn SĐT bom hàng…"
                          className="min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 focus:border-stone-900 focus:outline-none"
                        />
                      </div>
                    ) : null}

                    <div>
                      <p className="text-[11px] font-semibold tracking-wide text-stone-500 uppercase">
                        Các dấu hiệu hệ thống ghi nhận
                      </p>
                      {entries.length === 0 ? (
                        <p className="mt-1 text-xs text-stone-500">
                          Không có chỉ số chi tiết kèm theo.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {entries.map(([feature, value]) => {
                            const numeric = typeof value === "number" ? value : null;
                            const label = FEATURE_LABELS[feature] ?? feature.replace(/_/g, " ");
                            return (
                              <li key={feature} className="flex items-center gap-3">
                                <span className="w-44 truncate text-stone-700 sm:w-52">
                                  {label}
                                </span>
                                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                                  <span
                                    className={`block h-full ${
                                      numeric !== null && numeric < 0
                                        ? "bg-emerald-500"
                                        : "bg-rose-500"
                                    }`}
                                    style={{
                                      width: `${Math.min(100, Math.abs(numeric ?? 0) * 100)}%`,
                                    }}
                                  />
                                </span>
                                <span className="w-16 text-right font-mono tabular-nums text-stone-600">
                                  {numeric !== null ? numeric.toFixed(2) : String(value)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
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
