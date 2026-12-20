"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Cpu, ShieldAlert, ShieldCheck } from "lucide-react";
import { fetchSecurityHealthV2 } from "@/lib/analytics/client";
import type { AnomalyAlertItemV2, SecurityHealthResponseV2 } from "@/lib/analytics/contracts";
import { formatInt, formatPct } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";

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
  MEDIUM: "bg-amber-100 text-amber-900",
  LOW: "bg-stone-100 text-stone-800",
};

const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: "Nghiêm trọng",
  HIGH: "Cao",
  MEDIUM: "Trung bình",
  LOW: "Thấp",
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Mở",
  REVIEWING: "Đang xem xét",
  CONFIRMED: "Gian lận",
  CONFIRMED_FRAUD: "Gian lận",
  FALSE_POSITIVE: "Báo động giả",
  DISMISSED: "Đã bỏ qua",
};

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
  const [feedback, setFeedback] = useState<TriageFeedback | null>(null);
  const seqRef = useRef(0);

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
            message: body?.detail || "Tài khoản không có quyền Admin/Store Manager để duyệt cảnh báo.",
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
              ? "Máy chủ AI đang khởi động lại, vui lòng thử lại sau ít giây."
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
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Cảnh báo mở</p>
            <ShieldAlert className="h-4 w-4 text-rose-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(data.open_alerts_count)}
          </p>
          <p className="mt-1 text-xs text-stone-500">Toàn hệ thống đang chờ xử lý</p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Hủy / Hoàn / Lỗi TT</p>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-stone-900">
            {formatPct(data.order_cancel_rate_pct)} / {formatPct(data.order_return_rate_pct)}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Lỗi thanh toán: {formatPct(data.payment_failure_rate_pct)}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Nhật ký hệ thống</p>
            <ShieldCheck
              className={`h-4 w-4 ${data.audit_chain_intact ? "text-emerald-700" : "text-rose-700"}`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 text-lg font-semibold text-stone-900">
            {data.audit_chain_intact ? "Toàn vẹn" : "Cần kiểm tra"}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {formatInt(data.audit_events_count)} bản ghi nhật ký
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Bộ nhớ máy chủ</p>
            <Cpu className={`h-4 w-4 ${isRssHealthy ? "text-emerald-700" : "text-rose-700"}`} aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-stone-900">
            {data.runtime_rss_mb.toFixed(1)} / {rssLimit} MB
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-100">
            <div
              className={`h-full rounded-full ${isRssHealthy ? "bg-emerald-600" : "bg-rose-600"}`}
              style={{ width: `${rssPct}%` }}
            />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-stone-900">Cảnh báo gian lận &amp; bất thường</h2>
          <span className="text-xs text-stone-500">
            Hiển thị {formatInt(data.alerts.length)} bản ghi gần nhất
          </span>
        </div>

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
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                <th className="py-2.5 pr-3 font-medium">Mức độ</th>
                <th className="px-3 py-2.5 font-medium">Loại cảnh báo</th>
                <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                <th className="px-3 py-2.5 text-right font-medium">Điểm rủi ro</th>
                <th className="py-2.5 pl-3 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.alerts.map((alert) => {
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
                      <p className="font-medium">{alert.anomaly_type}</p>
                      <p className="text-xs text-stone-500">
                        {[alert.order_code ?? alert.entity_type, alert.order_channel, alert.warehouse_code]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-stone-700">
                      {STATUS_LABEL[alert.status.toUpperCase()] ?? alert.status}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-stone-900">
                      {alert.score.toFixed(1)}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      {actions.length > 0 ? (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {actions.map((action) => (
                            <button
                              key={action.next}
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTriage(alert, action.next)}
                              className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                                action.next === "CONFIRMED"
                                  ? "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"
                                  : action.next === "FALSE_POSITIVE"
                                    ? "border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
                                    : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                              }`}
                            >
                              {isBusy ? "..." : action.label}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-stone-400">Đã xử lý</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {data.alerts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-sm text-stone-500">
                    Hiện không có cảnh báo gian lận nào đang mở.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
