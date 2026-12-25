"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Cpu, Eye, Filter, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { fetchSecurityHealthV2 } from "@/lib/analytics/client";
import type { AnomalyAlertItemV2, SecurityHealthResponseV2 } from "@/lib/analytics/contracts";
import { formatInt, formatPct } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";
import { RiskCharts } from "./RiskCharts";

interface RiskTabProps {
  enabled: boolean;
}

type TriageActionStatus = "REVIEWING" | "CONFIRMED" | "FALSE_POSITIVE";

interface TriageFeedback {
  tone: "success" | "auth" | "error";
  message: string;
  showLoginLink?: boolean;
}

const SEVERITY_BADGE: Record<string, string> = {
  CRITICAL: "bg-rose-100 text-rose-900",
  HIGH: "bg-orange-100 text-orange-900",
  MEDIUM: "bg-blue-100 text-blue-900",
  LOW: "bg-stone-100 text-stone-800",
};

const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: "Nghiêm trọng",
  HIGH: "Cao",
  MEDIUM: "Trung bình",
  LOW: "Thấp",
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Chờ xử lý",
  REVIEWING: "Đang xem xét",
  CONFIRMED: "Đã xác nhận",
  CONFIRMED_FRAUD: "Đã xác nhận",
  FALSE_POSITIVE: "Không bất thường",
  DISMISSED: "Đã bỏ qua",
};

const ANOMALY_TYPE_LABEL: Record<string, string> = {
  cod_refusal_ring: "Nghi ngờ bom hàng COD theo nhóm",
  pos_discount_anomaly: "Giảm giá bất thường tại quầy",
  voucher_abuse: "Lạm dụng mã giảm giá",
  slow_drift_shrinkage: "Hao hụt tồn kho kéo dài",
  return_abuse: "Lạm dụng trả hàng hoàn tiền",
  payment_failure_spike: "Thanh toán lỗi tăng đột biến",
  high_value_order_anomaly: "Đơn giá trị cao bất thường",
  suspicious_login_burst: "Đăng nhập bất thường liên tiếp",
  abnormal_cancel_spike: "Hủy đơn tăng đột biến",
  click_fraud_affiliate: "Nghi ngờ gian lận lượt nhấp tiếp thị",
  account_takeover: "Nghi ngờ chiếm đoạt tài khoản",
  promo_abuse: "Lạm dụng chương trình khuyến mãi",
  inventory_shrinkage: "Hao hụt tồn kho bất thường",
};

const ANOMALY_GUIDANCE: Record<string, string> = {
  cod_refusal_ring:
    "Kiểm tra lịch sử từ chối nhận hàng, địa chỉ giao hàng và số điện thoại trùng lặp trước khi duyệt xuất kho COD.",
  pos_discount_anomaly:
    "Đối chiếu hóa đơn tại quầy với mức chiết khấu tối đa được phép và nhân viên thu ngân thực hiện ca đó.",
  voucher_abuse:
    "Kiểm tra các đơn hàng dùng cùng mã ưu đãi từ nhiều tài khoản trùng địa chỉ hoặc thiết bị.",
  slow_drift_shrinkage:
    "Đối chiếu biên bản kiểm kho gần nhất và lịch sử xuất nhập kho tại chi nhánh phát sinh chênh lệch.",
  return_abuse:
    "Kiểm tra tỷ lệ hoàn trả bất thường và tình trạng sản phẩm thực tế khi nhận lại từ khách.",
  payment_failure_spike:
    "Kiểm tra log cổng thanh toán và các lần thử thanh toán thất bại liên tiếp từ cùng một đơn hoặc tài khoản.",
  high_value_order_anomaly:
    "Gọi xác nhận trực tiếp với khách hàng trước khi đóng gói và xuất kho cho đơn giá trị lớn.",
  suspicious_login_burst:
    "Kiểm tra tần suất đăng nhập thất bại liên tiếp; cân nhắc khóa tạm thời hoặc yêu cầu đặt lại mật khẩu.",
  abnormal_cancel_spike:
    "Kiểm tra lý do hủy đơn đột biến tại kênh bán hoặc chi nhánh (hết hàng ảo, lỗi giá hoặc đơn ảo).",
  click_fraud_affiliate:
    "Đối chiếu tỷ lệ nhấp trên đơn hàng thực tế của mã tiếp thị liên kết trước khi duyệt chi trả hoa hồng.",
};

const ENTITY_TYPE_LABEL: Record<string, string> = {
  warehouse: "Kiểm kho",
  order: "Đơn hàng",
  customer: "Khách hàng",
  product: "Sản phẩm",
};

const CHANNEL_LABEL: Record<string, string> = {
  WEB: "Website",
  POS: "Cửa hàng",
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

const WAREHOUSE_LABEL: Record<string, string> = {
  "HUB-HCM": "Kho Tổng Thủ Đức",
  "HCM-Q1": "Cửa hàng Quận 1",
  "HCM-TD": "Cửa hàng Thủ Đức",
  "HN-CG": "Cửa hàng Cầu Giấy",
};

function formatAnomalyType(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (ANOMALY_TYPE_LABEL[key]) return ANOMALY_TYPE_LABEL[key];
  const cleaned = raw.replace(/_/g, " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "Cảnh báo bất thường";
}

function formatAlertContext(alert: AnomalyAlertItemV2): string {
  const target =
    alert.order_code ??
    (alert.entity_type ? ENTITY_TYPE_LABEL[alert.entity_type.toLowerCase()] ?? alert.entity_type : null);
  const channel = alert.order_channel
    ? CHANNEL_LABEL[alert.order_channel.toUpperCase()] ?? alert.order_channel
    : null;
  const warehouse = alert.warehouse_code
    ? WAREHOUSE_LABEL[alert.warehouse_code.toUpperCase()] ?? alert.warehouse_code
    : null;
  return [target, channel, warehouse].filter(Boolean).join(" · ");
}

function formatRiskScore(score: number): string {
  const normalized = score <= 1 ? Math.round(score * 100) : Math.round(score);
  return `${normalized} / 100`;
}

function toProblemDetails(err: unknown): ProblemDetails {
  if (err instanceof AnalyticsApiError) return err.problem;
  return {
    type: "about:blank",
    title: "Lỗi kết nối",
    status: 0,
    detail: err instanceof Error ? err.message : "Không thể tải dữ liệu an toàn vận hành.",
    instance: "",
    code: "NETWORK_ERROR",
    request_id: "n/a",
  };
}

function getAllowedActions(status: string): Array<{ next: TriageActionStatus; label: string }> {
  const upper = status.toUpperCase();
  if (upper === "OPEN") {
    return [
      { next: "REVIEWING", label: "Xem xét" },
      { next: "CONFIRMED", label: "Xác nhận" },
      { next: "FALSE_POSITIVE", label: "Bỏ qua" },
    ];
  }
  if (upper === "REVIEWING") {
    return [
      { next: "CONFIRMED", label: "Xác nhận" },
      { next: "FALSE_POSITIVE", label: "Bỏ qua" },
    ];
  }
  return [];
}

function isOpenStatus(status: string): boolean {
  const upper = status.toUpperCase();
  return upper === "OPEN" || upper === "REVIEWING";
}

export function RiskTab({ enabled }: RiskTabProps) {
  const [data, setData] = useState<SecurityHealthResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [pendingAlertId, setPendingAlertId] = useState<string | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<AnomalyAlertItemV2 | null>(null);
  const [feedback, setFeedback] = useState<TriageFeedback | null>(null);
  const [selectedSeverity, setSelectedSeverity] = useState<string | null>(null);
  const [selectedAnomalyType, setSelectedAnomalyType] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const seqRef = useRef(0);

  const statusCounts = useMemo(() => {
    const counts = { ALL: 0, OPEN: 0, REVIEWING: 0, CONFIRMED: 0, FALSE_POSITIVE: 0 };
    if (!data) return counts;
    counts.ALL = data.alerts.length;
    for (const alert of data.alerts) {
      const st = alert.status.toUpperCase();
      if (st === "OPEN") counts.OPEN += 1;
      else if (st === "REVIEWING") counts.REVIEWING += 1;
      else if (st === "CONFIRMED" || st === "CONFIRMED_FRAUD") counts.CONFIRMED += 1;
      else if (st === "FALSE_POSITIVE" || st === "DISMISSED") counts.FALSE_POSITIVE += 1;
    }
    return counts;
  }, [data]);

  const filteredAlerts = useMemo(() => {
    if (!data) return [];
    return data.alerts.filter((alert) => {
      if (selectedStatus !== "ALL") {
        const st = alert.status.toUpperCase();
        if (selectedStatus === "CONFIRMED" && st !== "CONFIRMED" && st !== "CONFIRMED_FRAUD") {
          return false;
        }
        if (
          selectedStatus === "FALSE_POSITIVE" &&
          st !== "FALSE_POSITIVE" &&
          st !== "DISMISSED"
        ) {
          return false;
        }
        if (
          (selectedStatus === "OPEN" || selectedStatus === "REVIEWING") &&
          st !== selectedStatus
        ) {
          return false;
        }
      }
      if (selectedSeverity && (alert.severity ?? "").toUpperCase() !== selectedSeverity) {
        return false;
      }
      if (
        selectedAnomalyType &&
        alert.anomaly_type.trim().toLowerCase() !== selectedAnomalyType
      ) {
        return false;
      }
      return true;
    });
  }, [data, selectedStatus, selectedSeverity, selectedAnomalyType]);

  const retry = useCallback(() => setReloadToken((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const seq = ++seqRef.current;

    const startTimer = window.setTimeout(() => {
      if (seq === seqRef.current && !controller.signal.aborted) {
        setIsLoading(true);
        setError(null);
      }
    }, 0);

    fetchSecurityHealthV2(20, controller.signal)
      .then((res) => {
        if (seq !== seqRef.current || controller.signal.aborted) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== seqRef.current || controller.signal.aborted || isAbortError(err)) return;
        setError(toProblemDetails(err));
      })
      .finally(() => {
        window.clearTimeout(startTimer);
        if (seq === seqRef.current && !controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      window.clearTimeout(startTimer);
      controller.abort();
    };
  }, [enabled, reloadToken]);

  async function handleTriage(alert: AnomalyAlertItemV2, nextStatus: TriageActionStatus) {
    setFeedback(null);
    setPendingAlertId(alert.id);
    try {
      const response = await fetch(`/api/admin/ai/fraud/alerts/${encodeURIComponent(alert.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          status: nextStatus,
          expected_status: alert.status,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        status?: string;
        detail?: string;
        message?: string;
      } | null;

      if (!response.ok) {
        if (response.status === 401) {
          setFeedback({
            tone: "auth",
            message: body?.detail || "Cần đăng nhập quản trị để duyệt cảnh báo gian lận.",
            showLoginLink: true,
          });
          return;
        }
        if (response.status === 403) {
          setFeedback({
            tone: "auth",
            message: body?.detail || "Tài khoản không có quyền Quản trị hoặc Quản lý cửa hàng để duyệt cảnh báo.",
          });
          return;
        }
        if (response.status === 409) {
          setFeedback({
            tone: "error",
            message: "Trạng thái cảnh báo đã thay đổi bởi người khác. Vui lòng tải lại danh sách.",
          });
          retry();
          return;
        }
        setFeedback({
          tone: "error",
          message:
            body?.message ||
            body?.detail ||
            (response.status >= 500
              ? "Hệ thống đang khởi động lại, vui lòng thử lại sau ít giây."
              : "Không thể cập nhật trạng thái cảnh báo."),
        });
        return;
      }

      const updatedStatus = body?.status ?? nextStatus;
      setData((prev) => {
        if (!prev) return prev;
        const wasOpen = isOpenStatus(alert.status);
        const nowOpen = isOpenStatus(updatedStatus);
        const openDelta = wasOpen && !nowOpen ? -1 : 0;
        return {
          ...prev,
          open_alerts_count: Math.max(0, prev.open_alerts_count + openDelta),
          alerts: prev.alerts.map((item) =>
            item.id === alert.id ? { ...item, status: updatedStatus } : item,
          ),
        };
      });
      setFeedback({
        tone: "success",
        message: `Đã cập nhật cảnh báo sang trạng thái "${STATUS_LABEL[updatedStatus] ?? updatedStatus}".`,
      });
    } catch {
      setFeedback({
        tone: "error",
        message: "Lỗi mạng khi cập nhật cảnh báo. Vui lòng thử lại.",
      });
    } finally {
      setPendingAlertId(null);
    }
  }

  if (error && !data) {
    return <ProblemBanner problem={error} onRetry={retry} />;
  }

  if (!data && isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-stone-200" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-stone-200" />
      </div>
    );
  }

  if (!data) return null;

  const rssLimit = Math.max(data.rss_limit_mb ?? 380, 1);
  const rssPct = Math.min(100, Math.max(0, (data.runtime_rss_mb / rssLimit) * 100));
  const isRssHealthy = data.runtime_rss_mb < rssLimit;

  return (
    <div className={`space-y-6 transition-opacity ${isLoading ? "opacity-60" : "opacity-100"}`}>
      {error ? <ProblemBanner problem={error} onRetry={retry} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">Cảnh báo chờ xử lý</p>
            <ShieldAlert className="h-4 w-4 text-rose-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(data.open_alerts_count)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Đang chờ quản trị kiểm tra</p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Tỷ lệ đơn sự cố</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-stone-900">
            Hủy {formatPct(data.order_cancel_rate_pct)} · Hoàn {formatPct(data.order_return_rate_pct)}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Thanh toán lỗi: {formatPct(data.payment_failure_rate_pct)}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">An toàn dữ liệu</p>
            <ShieldCheck
              className={`h-4 w-4 ${data.audit_chain_intact ? "text-emerald-700" : "text-rose-700"}`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 text-lg font-semibold text-stone-900">
            {data.audit_chain_intact ? "Ổn định" : "Cần kiểm tra"}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {formatInt(data.audit_events_count)} lượt ghi nhận hệ thống
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-stone-500">Bộ nhớ máy chủ</p>
            <Cpu className={`h-4 w-4 ${isRssHealthy ? "text-emerald-700" : "text-rose-700"}`} aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-stone-900">
            {data.runtime_rss_mb.toFixed(1).replace(".", ",")} / {rssLimit} MB
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-100">
            <div
              className={`h-full rounded-full ${isRssHealthy ? "bg-emerald-600" : "bg-rose-600"}`}
              style={{ width: `${rssPct}%` }}
            />
          </div>
        </div>
      </div>

      <RiskCharts
        alerts={data.alerts}
        openAlertsCount={data.open_alerts_count}
        selectedSeverity={selectedSeverity}
        selectedAnomalyType={selectedAnomalyType}
        onToggleSeverity={(sev) => setSelectedSeverity((cur) => (cur === sev ? null : sev))}
        onToggleAnomalyType={(type) =>
          setSelectedAnomalyType((cur) => (cur === type ? null : type))
        }
        formatAnomalyLabel={formatAnomalyType}
      />

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Cảnh báo an toàn vận hành</h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Hiển thị {formatInt(filteredAlerts.length)} / {formatInt(data.alerts.length)} cảnh báo gần nhất · Bấm biểu đồ hoặc trạng thái để lọc chéo
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/fraud"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-100"
            >
              <span>Trung tâm chống gian lận</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link
              href="/admin/audit"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100"
            >
              <span>Nhật ký kiểm toán</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div
          className="mt-3 flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Lọc theo trạng thái xử lý cảnh báo"
        >
          {(
            [
              { key: "ALL", label: "Tất cả", count: statusCounts.ALL },
              { key: "OPEN", label: "Chờ xử lý", count: statusCounts.OPEN },
              { key: "REVIEWING", label: "Đang xem xét", count: statusCounts.REVIEWING },
              { key: "CONFIRMED", label: "Đã xác nhận", count: statusCounts.CONFIRMED },
              { key: "FALSE_POSITIVE", label: "Không bất thường", count: statusCounts.FALSE_POSITIVE },
            ] as const
          ).map((item) => {
            const isActive = selectedStatus === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => setSelectedStatus(item.key)}
                className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                  isActive
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100"
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`font-mono tabular-nums ${
                    isActive ? "text-stone-200" : "text-stone-500"
                  }`}
                >
                  {formatInt(item.count)}
                </span>
              </button>
            );
          })}
        </div>

        {selectedSeverity || selectedAnomalyType ? (
          <div
            role="region"
            aria-label="Bộ lọc chéo cảnh báo đang áp dụng"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-300 bg-stone-100/90 px-3.5 py-2 text-xs text-stone-800"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-stone-900">
                <Filter className="h-3.5 w-3.5 text-stone-600" aria-hidden="true" />
                Đang lọc chéo:
              </span>
              {selectedAnomalyType ? (
                <button
                  type="button"
                  onClick={() => setSelectedAnomalyType(null)}
                  className="inline-flex min-h-[26px] items-center gap-1 rounded-full bg-stone-900 px-2.5 py-0.5 font-medium text-white hover:bg-stone-700"
                >
                  <span>Nhóm: {formatAnomalyType(selectedAnomalyType)}</span>
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
              {selectedSeverity ? (
                <button
                  type="button"
                  onClick={() => setSelectedSeverity(null)}
                  className="inline-flex min-h-[26px] items-center gap-1 rounded-full bg-stone-900 px-2.5 py-0.5 font-medium text-white hover:bg-stone-700"
                >
                  <span>Mức độ: {SEVERITY_LABEL[selectedSeverity] ?? selectedSeverity}</span>
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedSeverity(null);
                setSelectedAnomalyType(null);
              }}
              className="inline-flex min-h-[26px] items-center rounded-lg border border-stone-300 bg-white px-2.5 font-medium text-stone-700 hover:bg-stone-50 hover:text-stone-900"
            >
              Xóa bộ lọc
            </button>
          </div>
        ) : null}

        {feedback ? (
          <div
            role="alert"
            className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : feedback.tone === "auth"
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <span>{feedback.message}</span>
            {feedback.showLoginLink ? (
              <Link
                href="/admin/login?next=/admin/analytics%3Ftab%3Drisk"
                className="font-semibold underline underline-offset-2 hover:text-amber-950"
              >
                Đăng nhập quản trị
              </Link>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs text-stone-500">
                <th className="py-2.5 pr-3 font-medium">Mức độ</th>
                <th className="px-3 py-2.5 font-medium">Nội dung cảnh báo</th>
                <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                <th className="px-3 py-2.5 text-right font-medium">Mức độ rủi ro</th>
                <th className="py-2.5 pl-3 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredAlerts.map((alert) => {
                const badgeClass =
                  SEVERITY_BADGE[alert.severity?.toUpperCase?.() ?? ""] ??
                  "bg-stone-100 text-stone-800";
                const actions = getAllowedActions(alert.status);
                const isBusy = pendingAlertId === alert.id;
                return (
                  <tr key={alert.id} className="hover:bg-stone-50">
                    <td className="py-3 pr-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                        {SEVERITY_LABEL[alert.severity?.toUpperCase?.() ?? ""] ?? alert.severity}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-stone-900">
                      <p className="font-medium">{formatAnomalyType(alert.anomaly_type)}</p>
                      <p className="mt-0.5 text-xs text-stone-500">{formatAlertContext(alert)}</p>
                    </td>
                    <td className="px-3 py-3 text-xs text-stone-700">
                      {STATUS_LABEL[alert.status.toUpperCase()] ?? alert.status}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-stone-900">
                      {formatRiskScore(alert.score)}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedAlert(alert)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-100"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          Chi tiết
                        </button>
                        {actions
                          .filter((a) => a.next !== "REVIEWING")
                          .map((action) => (
                            <button
                              key={action.next}
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTriage(alert, action.next)}
                              className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                                action.next === "CONFIRMED"
                                  ? "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"
                                  : "border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
                              }`}
                            >
                              {isBusy ? "..." : action.label}
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredAlerts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-sm text-stone-500">
                    {data.alerts.length > 0 ? (
                      <div className="flex flex-col items-center gap-2">
                        <span>Không có cảnh báo nào khớp bộ lọc đang chọn.</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStatus("ALL");
                            setSelectedSeverity(null);
                            setSelectedAnomalyType(null);
                          }}
                          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-100"
                        >
                          Xóa bộ lọc
                        </button>
                      </div>
                    ) : (
                      "Hiện không có cảnh báo gian lận nào đang mở."
                    )}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {selectedAlert ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="risk-alert-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAlert(null);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-stone-100 pb-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Chi tiết cảnh báo rủi ro
                </p>
                <h3
                  id="risk-alert-modal-title"
                  className="mt-0.5 text-base font-semibold text-stone-900"
                >
                  {formatAnomalyType(selectedAlert.anomaly_type)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlert(null)}
                aria-label="Đóng chi tiết cảnh báo"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <dt className="text-stone-500">Mức độ rủi ro</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-stone-900 tabular-nums">
                  {formatRiskScore(selectedAlert.score)}
                </dd>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <dt className="text-stone-500">Trạng thái hiện tại</dt>
                <dd className="mt-1 text-sm font-semibold text-stone-900">
                  {STATUS_LABEL[selectedAlert.status.toUpperCase()] ?? selectedAlert.status}
                </dd>
              </div>
              <div className="col-span-2 rounded-xl border border-stone-200 bg-white p-3">
                <dt className="text-stone-500">Đối tượng liên quan</dt>
                <dd className="mt-1 flex flex-wrap items-center justify-between gap-2 font-medium text-stone-900">
                  <span>{formatAlertContext(selectedAlert) || "Hệ thống vận hành"}</span>
                  {selectedAlert.order_code ? (
                    <Link
                      href={`/admin/orders?q=${encodeURIComponent(selectedAlert.order_code)}`}
                      className="text-xs font-semibold text-stone-900 underline hover:text-stone-600"
                    >
                      Mở đơn {selectedAlert.order_code} →
                    </Link>
                  ) : null}
                </dd>
              </div>
            </dl>

            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs leading-relaxed text-amber-950">
              <p className="font-semibold">Hướng dẫn kiểm tra thực tế</p>
              <p className="mt-1">
                {ANOMALY_GUIDANCE[selectedAlert.anomaly_type.trim().toLowerCase()] ??
                  "Kiểm tra lịch sử đơn hàng, thông tin khách hàng và chứng từ liên quan trước khi xác nhận hoặc bỏ qua cảnh báo."}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 pt-4">
              {getAllowedActions(selectedAlert.status).map((action) => (
                <button
                  key={action.next}
                  type="button"
                  disabled={pendingAlertId === selectedAlert.id}
                  onClick={async () => {
                    await handleTriage(selectedAlert, action.next);
                    setSelectedAlert(null);
                  }}
                  className={`min-h-[40px] rounded-xl border px-3.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    action.next === "CONFIRMED"
                      ? "border-rose-300 bg-rose-600 text-white hover:bg-rose-700"
                      : action.next === "REVIEWING"
                        ? "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                        : "border-stone-300 bg-white text-stone-800 hover:bg-stone-100"
                  }`}
                >
                  {action.next === "REVIEWING"
                    ? "Nhận kiểm tra"
                    : action.next === "CONFIRMED"
                      ? "Xác nhận bất thường"
                      : "Bỏ qua (hợp lệ)"}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedAlert(null)}
                className="min-h-[40px] rounded-xl border border-stone-200 bg-stone-50 px-3.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
