"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, ShieldAlert, ShieldX } from "lucide-react";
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
  CRITICAL: { label: "Nghiêm trọng", tone: "bg-red-100 text-red-800 border-red-200" },
  HIGH: { label: "Rủi ro cao", tone: "bg-orange-100 text-orange-800 border-orange-200" },
  MEDIUM: { label: "Cần kiểm tra", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  LOW: { label: "Theo dõi", tone: "bg-stone-100 text-stone-700 border-stone-200" },
};

const ANOMALY_META: Record<string, { label: string; guidance: string }> = {
  suspicious_login_burst: {
    label: "Đăng nhập bất thường liên tiếp",
    guidance: "Kiểm tra địa chỉ IP, lịch sử đăng nhập và khóa tạm thời tài khoản nếu phát hiện truy cập trái phép.",
  },
  cod_refusal_ring: {
    label: "Nghi vấn nhóm bom hàng COD",
    guidance: "Đối chiếu số điện thoại, địa chỉ nhận và lịch sử hoàn đơn; yêu cầu xác nhận qua điện thoại hoặc đặt cọc trước khi giao.",
  },
  abnormal_cancel_spike: {
    label: "Hủy đơn tăng đột biến",
    guidance: "Kiểm tra nguyên nhân hủy đơn (tồn kho, giao chậm hoặc đặt ảo) và đối soát đơn hàng liên quan.",
  },
  click_fraud_affiliate: {
    label: "Nghi vấn gian lận lượt nhấn tiếp thị",
    guidance: "Rà soát nguồn lưu lượng cộng tác viên và tỷ lệ chuyển đổi đơn thật trước khi đối soát hoa hồng.",
  },
  high_value_order: {
    label: "Đơn hàng giá trị cao bất thường",
    guidance: "Gọi xác nhận thông tin người nhận và kiểm tra trạng thái thanh toán trước khi xuất kho.",
  },
  velocity_spike: {
    label: "Tần suất đặt đơn tăng đột biến",
    guidance: "Kiểm tra dấu hiệu đặt đơn tự động, giữ tồn ảo hoặc lạm dụng mã giảm giá.",
  },
  return_abuse: {
    label: "Nghi vấn lạm dụng đổi trả",
    guidance: "Đối chiếu tỷ lệ hoàn trả của tài khoản và kiểm tra kỹ tình trạng sản phẩm hoàn về trước khi hoàn tiền.",
  },
  voucher_abuse: {
    label: "Nghi vấn lạm dụng mã khuyến mãi",
    guidance: "Kiểm tra số lượng tài khoản trùng thiết bị hoặc địa chỉ sử dụng cùng mã giảm giá.",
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
  { key: "REVIEWING", label: "Đang xem xét" },
  { key: "CONFIRMED", label: "Đã xác nhận" },
  { key: "FALSE_POSITIVE", label: "Báo động giả" },
  { key: "ALL", label: "Tất cả" },
] as const;

function getAnomalyMeta(rawType: string): { label: string; guidance: string } {
  const key = rawType.toLowerCase();
  if (ANOMALY_META[key]) return ANOMALY_META[key];
  return {
    label: "Cảnh báo giao dịch bất thường",
    guidance: "Kiểm tra chi tiết đơn hàng, lịch sử tài khoản và đối soát chứng từ liên quan trước khi ra quyết định.",
  };
}

function explanationEntries(explanation: Record<string, unknown>): [string, unknown][] {
  const contrib = explanation.feature_contributions;
  if (contrib && typeof contrib === "object" && !Array.isArray(contrib)) {
    return Object.entries(contrib as Record<string, unknown>);
  }
  return Object.entries(explanation).filter(([key]) => key !== "feature_contributions");
}

export function FraudQueue({ canTriage }: { canTriage: boolean }) {
  const [data, setData] = useState<AnomalyAlertList | null>(null);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_TABS)[number]["key"]>("OPEN");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async (status: string) => {
    setError(null);
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page_size: "30" });
      if (status !== "ALL") qs.set("status", status);
      const res = await fetch(`/api/backend/api/v1/admin/anomaly-alerts?${qs.toString()}`, {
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
    const timer = window.setTimeout(() => void load(statusFilter), 0);
    return () => window.clearTimeout(timer);
  }, [load, statusFilter]);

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
      void load(statusFilter);
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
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
        {data ? (
          <span className="px-2 text-xs text-stone-500">{data.total} cảnh báo</span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-stone-500">Đang tải danh sách cảnh báo…</p>
      ) : !data || data.items.length === 0 ? (
        <p className="rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Không có cảnh báo nào ở trạng thái này.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {data.items.map((alert) => {
            const expanded = expandedId === alert.id;
            const entries = explanationEntries(alert.explanation_json ?? {});
            const sevMeta = SEVERITY_META[alert.severity] ?? SEVERITY_META.LOW;
            const anomalyMeta = getAnomalyMeta(alert.anomaly_type);
            const whLabel = alert.warehouse_code
              ? (WAREHOUSE_LABELS[alert.warehouse_code] ?? alert.warehouse_code)
              : "Toàn hệ thống";
            const isActionable = alert.status === "OPEN" || alert.status === "REVIEWING";

            return (
              <li key={alert.id} className="rounded-xl border border-stone-200 bg-white">
                <div className="flex flex-wrap items-center gap-3 p-4">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${sevMeta.tone}`}
                  >
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {sevMeta.label}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-stone-900">
                      {anomalyMeta.label}
                      {alert.order_code ? (
                        <span className="ml-2 font-mono text-xs text-stone-500">
                          {alert.order_code}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Điểm rủi ro {(alert.score * 100).toFixed(0)}% · {whLabel}
                      {typeof alert.order_total_vnd === "number"
                        ? ` · ${formatVnd(alert.order_total_vnd)}`
                        : ""}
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
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-red-700 px-3 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-50"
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
                    <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-950">
                      <p className="font-semibold">Hướng dẫn kiểm tra và xử lý</p>
                      <p className="mt-1 text-amber-900">{anomalyMeta.guidance}</p>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold tracking-wide text-stone-500 uppercase">
                        Các dấu hiệu hệ thống ghi nhận
                      </p>
                      {entries.length === 0 ? (
                        <p className="mt-1 text-xs text-stone-500">Không có chỉ số chi tiết kèm theo.</p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {entries.map(([feature, value]) => {
                            const numeric = typeof value === "number" ? value : null;
                            const label = FEATURE_LABELS[feature] ?? feature.replace(/_/g, " ");
                            return (
                              <li key={feature} className="flex items-center gap-3">
                                <span className="w-52 truncate text-stone-700">{label}</span>
                                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                                  <span
                                    className={`block h-full ${numeric !== null && numeric < 0 ? "bg-emerald-500" : "bg-red-500"}`}
                                    style={{
                                      width: `${Math.min(100, Math.abs(numeric ?? 0) * 100)}%`,
                                    }}
                                  />
                                </span>
                                <span className="w-20 text-right font-mono tabular-nums text-stone-600">
                                  {numeric !== null ? numeric.toFixed(3) : String(value)}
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
