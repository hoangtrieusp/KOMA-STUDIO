"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cpu, ShieldAlert, ShieldCheck } from "lucide-react";
import { fetchSecurityHealthV2 } from "@/lib/analytics/client";
import type { SecurityHealthResponseV2 } from "@/lib/analytics/contracts";
import { formatInt, formatPct } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";

interface RiskTabProps {
  enabled: boolean;
}

const SEVERITY_BADGE: Record<string, string> = {
  CRITICAL: "bg-rose-100 text-rose-900",
  HIGH: "bg-orange-100 text-orange-900",
  MEDIUM: "bg-amber-100 text-amber-900",
  LOW: "bg-stone-100 text-stone-800",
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

export function RiskTab({ enabled }: RiskTabProps) {
  const [data, setData] = useState<SecurityHealthResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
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
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Chuỗi kiểm toán</p>
            <ShieldCheck
              className={`h-4 w-4 ${data.audit_chain_intact ? "text-emerald-700" : "text-rose-700"}`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 text-lg font-semibold text-stone-900">
            {data.audit_chain_intact ? "Toàn vẹn" : "Cần kiểm tra"}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {formatInt(data.audit_events_count)} sự kiện audit
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500">RAM FastAPI (RSS)</p>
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

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                <th className="py-2.5 pr-3 font-medium">Mức độ</th>
                <th className="px-3 py-2.5 font-medium">Loại cảnh báo</th>
                <th className="px-3 py-2.5 font-medium">Trạng thái</th>
                <th className="py-2.5 pl-3 text-right font-medium">Điểm rủi ro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.alerts.map((alert) => {
                const badgeClass =
                  SEVERITY_BADGE[alert.severity?.toUpperCase?.() ?? ""] ??
                  "bg-stone-100 text-stone-800";
                return (
                  <tr key={alert.id} className="hover:bg-stone-50">
                    <td className="py-3 pr-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                        {alert.severity}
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
                    <td className="px-3 py-3 font-mono text-xs text-stone-700">{alert.status}</td>
                    <td className="py-3 pl-3 text-right font-mono font-medium tabular-nums text-stone-900">
                      {alert.score.toFixed(1)}
                    </td>
                  </tr>
                );
              })}
              {data.alerts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-sm text-stone-500">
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
