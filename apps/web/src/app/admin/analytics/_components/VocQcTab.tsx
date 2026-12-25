"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MessageSquareQuote,
  ReceiptText,
  Sparkles,
  Star,
  UserRound,
} from "lucide-react";
import { fetchVocQcV2 } from "@/lib/analytics/client";
import type { VocQcSummaryResponseV2 } from "@/lib/analytics/contracts";
import { formatInt, formatPct } from "@/lib/analytics/format";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";
import { ProblemBanner } from "./ProblemBanner";

interface SampleReviewItem {
  review_id: string;
  reviewer_name: string;
  rating: number;
  created_at: string;
  order_code?: string | null;
  verified_purchase?: boolean;
  comment: string;
}

type QcAlertWithReviews = NonNullable<VocQcSummaryResponseV2["qc_alerts"]>[number] & {
  sample_reviews?: SampleReviewItem[];
};

function formatReviewDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

interface VocQcTabProps {
  enabled: boolean;
}

const ASPECT_LABELS: Record<string, { name: string; hint: string }> = {
  chat_lieu: { name: "Chất liệu", hint: "Độ mềm, thoáng mát, co giãn và độ bền vải" },
  kich_co: { name: "Kích cỡ", hint: "Độ vừa vặn vai, tay áo, chiều dài và bảng size" },
  gia_ca: { name: "Giá bán", hint: "Mức giá so với chất lượng thực tế" },
  dich_vu: { name: "Dịch vụ", hint: "Tư vấn, đóng gói và thời gian giao hàng" },
  kieu_dang: { name: "Kiểu dáng", hint: "Màu sắc, đường may và thẩm mỹ tổng thể" },
};

const QC_LEVEL_META: Record<string, { label: string; badgeClass: string }> = {
  CRITICAL: { label: "Cần xử lý ngay", badgeClass: "bg-rose-100 text-rose-900 border-rose-300" },
  HIGH: { label: "Cảnh báo cao", badgeClass: "bg-orange-100 text-orange-900 border-orange-300" },
  MEDIUM: { label: "Cần kiểm tra", badgeClass: "bg-amber-50 text-amber-900 border-amber-200" },
  OK: { label: "Theo dõi nhẹ", badgeClass: "bg-stone-100 text-stone-700 border-stone-200" },
};

function toProblemDetails(err: unknown): ProblemDetails {
  if (err instanceof AnalyticsApiError) return err.problem;
  return {
    type: "about:blank",
    title: "Lỗi kết nối",
    status: 0,
    detail: err instanceof Error ? err.message : "Không thể tải dữ liệu phân tích đánh giá khách hàng.",
    instance: "",
    code: "NETWORK_ERROR",
    request_id: "n/a",
  };
}

export function VocQcTab({ enabled }: VocQcTabProps) {
  const [data, setData] = useState<VocQcSummaryResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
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

    fetchVocQcV2(15, controller.signal)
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-stone-200" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-stone-200" />
      </div>
    );
  }

  if (!data) return null;

  const aspects = [...(data.aspect_scorecard ?? [])].sort((a, b) => b.pos_pct - a.pos_pct);
  const alerts = data.qc_alerts ?? [];
  const bestAspect = aspects[0];
  const weakestAspect = [...aspects].sort((a, b) => b.neg_pct - a.neg_pct)[0];

  return (
    <div className={`space-y-6 transition-opacity ${isLoading ? "opacity-60" : "opacity-100"}`}>
      {error ? <ProblemBanner problem={error} onRetry={retry} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Đánh giá đã phân tích</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatInt(data.analyzed_reviews)}
            <span className="ml-1.5 text-sm font-normal text-stone-400">
              / {formatInt(data.total_reviews)}
            </span>
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Tổng hợp cảm nhận khách hàng theo 5 tiêu chí sản phẩm
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Điểm mạnh nổi bật</p>
          <p className="mt-2 text-lg font-semibold text-emerald-700">
            {bestAspect ? (ASPECT_LABELS[bestAspect.aspect_key]?.name ?? bestAspect.aspect_key) : "—"}{" "}
            <span className="font-mono text-base tabular-nums">
              ({bestAspect ? formatPct(bestAspect.pos_pct) : "—"})
            </span>
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Cần cải thiện nhất:{" "}
            <strong className="text-stone-800">
              {weakestAspect
                ? `${ASPECT_LABELS[weakestAspect.aspect_key]?.name ?? weakestAspect.aspect_key} (${formatPct(weakestAspect.neg_pct)} chưa hài lòng)`
                : "—"}
            </strong>
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-stone-500">Sản phẩm cần kiểm tra</p>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              data.flagged_qc_rows > 0 ? "text-amber-700" : "text-emerald-700"
            }`}
          >
            {formatInt(data.flagged_qc_rows)} sản phẩm
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Trên tổng {formatInt(data.total_qc_rows)} dòng sản phẩm đang theo dõi
          </p>
        </div>
      </div>

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Sparkles className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Mức độ hài lòng theo từng yếu tố
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Tỷ lệ khách khen (xanh), trung lập (xám) và chưa hài lòng (đỏ) trên từng tiêu chí
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden="true" />
              Tích cực
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-stone-300" aria-hidden="true" />
              Trung lập
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
              Chưa hài lòng
            </span>
          </div>
        </div>

        <ul className="mt-5 space-y-4">
          {aspects.map((item) => {
            const meta = ASPECT_LABELS[item.aspect_key] ?? {
              name: item.aspect_key,
              hint: "",
            };
            return (
              <li key={item.aspect_key} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-stone-900">{meta.name}</span>
                    {item.flagged_products_count > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {item.flagged_products_count} mẫu cần kiểm tra
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-emerald-700 font-semibold">{formatPct(item.pos_pct)}</span>
                    <span className="text-stone-400">{formatPct(item.neu_pct)}</span>
                    <span className="text-rose-700 font-medium">{formatPct(item.neg_pct)}</span>
                    <span className="text-stone-400">({formatInt(item.n_active)} lượt)</span>
                  </div>
                </div>
                <div
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100"
                  role="img"
                  aria-label={`${meta.name}: ${formatPct(item.pos_pct)} tích cực, ${formatPct(item.neg_pct)} chưa hài lòng`}
                >
                  <div className="bg-emerald-600" style={{ width: `${item.pos_pct}%` }} />
                  <div className="bg-stone-300" style={{ width: `${item.neu_pct}%` }} />
                  <div className="bg-rose-500" style={{ width: `${item.neg_pct}%` }} />
                </div>
                {meta.hint ? <p className="text-[11px] text-stone-400">{meta.hint}</p> : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <MessageSquareQuote className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Sản phẩm khách góp ý nhiều
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Ưu tiên các mẫu có tỷ lệ phàn nàn cao để bộ phận sản xuất và thiết kế điều chỉnh kịp thời
            </p>
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            Chưa phát hiện sản phẩm nào vượt ngưỡng cảnh báo chất lượng.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {(alerts as QcAlertWithReviews[]).map((alert) => {
              const cardKey = `${alert.product_id}-${alert.aspect_key}`;
              const levelMeta = QC_LEVEL_META[(alert.qc_alert_level || "").toUpperCase()] ?? {
                label: alert.qc_alert_level,
                badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
              };
              const aspectName = ASPECT_LABELS[alert.aspect_key]?.name ?? alert.aspect_key;
              const reviews = alert.sample_reviews ?? [];
              const isExpanded = Boolean(expandedKeys[cardKey]);
              const visibleReviews = isExpanded ? reviews : reviews.slice(0, 2);

              return (
                <article
                  key={cardKey}
                  className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-stone-900">
                          {alert.product_name}
                        </h3>
                        <span className="rounded bg-stone-200/70 px-1.5 py-0.5 font-mono text-[11px] text-stone-700">
                          {alert.spu_code}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-stone-600">
                        Khía cạnh:{" "}
                        <strong className="text-stone-900">{aspectName}</strong> ·{" "}
                        <span className="font-mono tabular-nums text-rose-700 font-semibold">
                          {formatPct(alert.eb_neg_rate * 100)}
                        </span>{" "}
                        chưa hài lòng ({formatInt(alert.n_neg)}/{formatInt(alert.n_active)} đánh giá)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${levelMeta.badgeClass}`}
                      >
                        {levelMeta.label}
                      </span>
                      <Link
                        href="/admin/qc"
                        className="inline-flex min-h-[30px] items-center rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-800 hover:bg-stone-100"
                      >
                        Xử lý QC
                      </Link>
                      <Link
                        href="/admin/products"
                        className="inline-flex min-h-[30px] items-center rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
                      >
                        Xem sản phẩm
                      </Link>
                    </div>
                  </div>

                  {visibleReviews.length > 0 ? (
                    <div className="mt-3 space-y-2.5">
                      {visibleReviews.map((rv) => (
                        <div
                          key={rv.review_id}
                          className="rounded-lg border border-stone-200/80 bg-white px-3.5 py-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500">
                            <span className="inline-flex items-center gap-1 font-medium text-stone-800">
                              <UserRound className="h-3 w-3 text-stone-400" aria-hidden="true" />
                              {rv.reviewer_name}
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums ${
                                rv.rating <= 2
                                  ? "text-rose-700"
                                  : rv.rating === 3
                                    ? "text-amber-700"
                                    : "text-emerald-700"
                              }`}
                            >
                              <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                              {rv.rating}/5
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Calendar className="h-3 w-3 text-stone-400" aria-hidden="true" />
                              {formatReviewDate(rv.created_at)}
                            </span>
                            {rv.order_code ? (
                              <span className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-stone-700">
                                <ReceiptText className="h-3 w-3 text-stone-400" aria-hidden="true" />
                                Đơn {rv.order_code}
                              </span>
                            ) : null}
                            {rv.verified_purchase ? (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700">
                                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                                Đã mua hàng
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-stone-700">
                            “{rv.comment}”
                          </p>
                        </div>
                      ))}

                      {reviews.length > 2 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedKeys((prev) => ({
                              ...prev,
                              [cardKey]: !prev[cardKey],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 transition-colors hover:text-stone-900"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                              Thu gọn
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                              Xem thêm {reviews.length - 2} góp ý khác
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  ) : alert.sample_comments && alert.sample_comments.length > 0 ? (
                    <div className="mt-3 space-y-2">
                      {alert.sample_comments.map((comment, idx) => (
                        <p
                          key={idx}
                          className="rounded-lg border border-stone-200/80 bg-white px-3 py-2 text-xs leading-relaxed text-stone-700"
                        >
                          “{comment}”
                        </p>
                      ))}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
