"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, MessageSquareText, ShieldAlert, TrendingUp } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { formatVnd } from "@/lib/format";

type AbsaPredictResponse = components["schemas"]["AbsaPredictResponse"];
type AspectPrediction = components["schemas"]["AspectPrediction"];
type ProductForecastResponse = components["schemas"]["ProductForecastResponse"];
type TriageStatus = "CONFIRMED" | "FALSE_POSITIVE";

export interface SecurityAlertSummary {
  id: string;
  entity_type: string;
  anomaly_type: string;
  severity: string;
  score: number;
  status: string;
  explanation_json: Record<string, unknown> | null;
}

export interface ForecastProductOption {
  productId: string;
  sku: string;
  productName: string;
}

interface AiOpsPanelsProps {
  alerts: SecurityAlertSummary[];
  forecastProducts?: ForecastProductOption[];
  selectedProductId?: string | null;
  onAlertUpdated?: () => void;
}

const ASPECT_LABELS: Record<string, string> = {
  chat_lieu: "Chất liệu",
  kieu_dang: "Kiểu dáng",
  kich_co: "Kích cỡ",
  gia_ca: "Giá cả",
  dich_vu: "Dịch vụ",
};

const SENTIMENT_LABELS: Record<string, string> = {
  POS: "Tích cực",
  NEG: "Tiêu cực",
  NEU: "Trung tính",
  NONE: "Không đề cập",
};

const ALERT_STATUS_LABELS: Record<string, string> = {
  OPEN: "Chờ xử lý",
  REVIEWING: "Đang kiểm tra",
  CONFIRMED: "Đã xác nhận gian lận",
  CONFIRMED_FRAUD: "Đã xác nhận gian lận",
  FALSE_POSITIVE: "Đã đánh dấu báo nhầm",
  DISMISSED: "Đã bỏ qua",
};

const ANOMALY_TYPE_LABELS: Record<string, string> = {
  cod_refusal_ring: "Nghi vấn cụm bom hàng COD",
  voucher_splitting_race: "Nghi vấn tách đơn trục lợi mã giảm giá",
  voucher_abuse: "Nghi vấn lạm dụng mã giảm giá",
  pos_discount_abuse: "Chiết khấu tại quầy bất thường",
  pos_discount_anomaly: "Chiết khấu tại quầy bất thường",
  contextual_pos_discount: "Chiết khấu tại quầy bất thường",
  inventory_shrinkage: "Hao hụt tồn kho bất thường",
  slow_drift_shrinkage: "Hao hụt tồn kho âm thầm theo thời gian",
};

const ENTITY_TYPE_LABELS: Record<string, string> = {
  order: "Đơn hàng",
  pos_order: "Đơn tại quầy",
  voucher_redemption: "Lượt dùng mã giảm giá",
};

const FORECAST_SOURCE_LABELS: Record<string, string> = {
  m2_batch_insight: "Dự báo định kỳ",
  velocity_7d_fallback: "Ước tính nhanh theo sức bán 7 ngày",
  velocity_fallback: "Ước tính nhanh theo sức bán 7 ngày",
};

function renderHighlightedReview(text: string, aspects: AspectPrediction[]) {
  const spans = aspects
    .flatMap((a) =>
      (a.rationales ?? []).map((r) => ({
        start: Math.max(0, Math.min(text.length, r.char_start)),
        end: Math.max(0, Math.min(text.length, r.char_end)),
        sentiment: a.sentiment,
      })),
    )
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);

  if (spans.length === 0) {
    return <span>{text}</span>;
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (span.start < cursor) continue;
    if (span.start > cursor) {
      nodes.push(<span key={`t-${i}`}>{text.slice(cursor, span.start)}</span>);
    }
    const cls =
      span.sentiment === "NEG"
        ? "rounded bg-rose-100 px-1 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
        : span.sentiment === "POS"
          ? "rounded bg-emerald-100 px-1 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          : "rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
    nodes.push(
      <mark key={`m-${i}`} className={cls}>
        {text.slice(span.start, span.end)}
      </mark>,
    );
    cursor = span.end;
  }
  if (cursor < text.length) {
    nodes.push(<span key="tail">{text.slice(cursor)}</span>);
  }
  return <>{nodes}</>;
}

export function AiOpsPanels({
  alerts,
  forecastProducts = [],
  selectedProductId = null,
  onAlertUpdated,
}: AiOpsPanelsProps) {
  const [activeTab, setActiveTab] = useState<"M4" | "M5" | "M2">("M4");

  // M4 Fraud Triage state
  const [triageBusyId, setTriageBusyId] = useState<string | null>(null);
  const [triageFeedback, setTriageFeedback] = useState<{
    kind: "ok" | "conflict" | "error";
    message: string;
  } | null>(null);

  // M5 ABSA state
  const [reviewText, setReviewText] = useState(
    "Vải mỏng hơi nhăn nhưng form đẹp và giao hàng nhanh, đóng gói kỹ.",
  );
  const [absaLoading, setAbsaLoading] = useState(false);
  const [absaResult, setAbsaResult] = useState<AbsaPredictResponse | null>(null);
  const [absaError, setAbsaError] = useState<string | null>(null);

  // M2 Forecast drill-down state
  const [productIdInput, setProductIdInput] = useState("");
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastResult, setForecastResult] = useState<ProductForecastResponse | null>(null);
  const [forecastError, setForecastError] = useState<string | null>(null);

  const fetchForecastById = useCallback(async (productId: string) => {
    const cleaned = productId.trim();
    if (!cleaned) return;
    setProductIdInput(cleaned);
    setForecastLoading(true);
    setForecastError(null);
    setForecastResult(null);
    try {
      const { data, error, response } = await browserApi.GET("/api/v1/ai/forecast/{product_id}", {
        params: { path: { product_id: cleaned } },
      });
      if (error || !data) {
        const msg =
          typeof error === "object" && error && "message" in error
            ? String((error as { message?: string }).message)
            : `Không tìm thấy dự báo (${response.status})`;
        setForecastError(msg);
        return;
      }
      setForecastResult(data);
    } catch {
      setForecastError("Lỗi kết nối khi tra cứu dự báo nhu cầu sản phẩm.");
    } finally {
      setForecastLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedProductId) return;
    setActiveTab("M2");
    void fetchForecastById(selectedProductId);
  }, [selectedProductId, fetchForecastById]);

  async function handleTriage(alert: SecurityAlertSummary, nextStatus: TriageStatus) {
    setTriageBusyId(alert.id);
    setTriageFeedback(null);
    try {
      const resp = await fetch(`/api/admin/ai/fraud/alerts/${encodeURIComponent(alert.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          expected_status: alert.status.toUpperCase(),
        }),
      });
      const body = (await resp.json().catch(() => ({}))) as { message?: string };
      if (resp.status === 409) {
        setTriageFeedback({
          kind: "conflict",
          message:
            body.message ||
            "Cảnh báo này vừa được nhân viên khác cập nhật. Dữ liệu đang được tải lại.",
        });
        onAlertUpdated?.();
        return;
      }
      if (!resp.ok) {
        setTriageFeedback({
          kind: "error",
          message: body.message || `Không thể cập nhật trạng thái (mã ${resp.status}).`,
        });
        return;
      }
      setTriageFeedback({
        kind: "ok",
        message: `Đã chuyển cảnh báo sang trạng thái "${ALERT_STATUS_LABELS[nextStatus] ?? nextStatus}".`,
      });
      onAlertUpdated?.();
    } catch {
      setTriageFeedback({
        kind: "error",
        message: "Lỗi kết nối máy chủ khi cập nhật cảnh báo.",
      });
    } finally {
      setTriageBusyId(null);
    }
  }

  async function handleAbsaPredict(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewText.trim()) return;
    setAbsaLoading(true);
    setAbsaError(null);
    try {
      const resp = await fetch("/api/admin/ai/absa/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: reviewText.trim(), persist: false }),
      });
      const body = (await resp.json().catch(() => ({}))) as AbsaPredictResponse & {
        message?: string;
      };
      if (!resp.ok) {
        setAbsaError(body.message || `Không thể phân tích đánh giá (mã ${resp.status}).`);
        return;
      }
      setAbsaResult(body);
    } catch {
      setAbsaError("Không thể kết nối tới dịch vụ phân tích đánh giá.");
    } finally {
      setAbsaLoading(false);
    }
  }

  async function handleForecastLookup(e: React.FormEvent) {
    e.preventDefault();
    await fetchForecastById(productIdInput);
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            Trung tâm Vận hành AI
          </h2>
          <p className="text-xs text-zinc-500">
            Kiểm duyệt cảnh báo gian lận, phân tích đánh giá khách hàng và tra cứu dự báo tồn kho
          </p>
        </div>
        <div className="flex gap-1.5 rounded-xl bg-zinc-100 p-1 text-xs font-medium dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => {
              setActiveTab("M4");
              setTriageFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              activeTab === "M4"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Kiểm duyệt gian lận
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("M5")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              activeTab === "M5"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Phân tích đánh giá &amp; Chất lượng
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("M2")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              activeTab === "M2"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            Dự báo nhu cầu
          </button>
        </div>
      </div>

      {activeTab === "M4" && (
        <div className="mt-4 space-y-3">
          {triageFeedback && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                triageFeedback.kind === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : triageFeedback.kind === "conflict"
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                    : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
              }`}
            >
              {triageFeedback.kind === "ok" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{triageFeedback.message}</span>
            </div>
          )}

          {alerts.length === 0 ? (
            <p className="text-xs text-zinc-500">Không có cảnh báo gian lận đang chờ xử lý.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {alerts.slice(0, 6).map((alert) => {
                const statusUpper = alert.status.toUpperCase();
                const canTriage = statusUpper === "OPEN" || statusUpper === "REVIEWING";
                const busy = triageBusyId === alert.id;
                return (
                  <div
                    key={alert.id}
                    className="rounded-xl border border-zinc-200 p-3.5 text-xs dark:border-zinc-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {ANOMALY_TYPE_LABELS[alert.anomaly_type] ?? alert.anomaly_type}
                      </span>
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium dark:bg-zinc-800">
                        {ALERT_STATUS_LABELS[statusUpper] ?? statusUpper} · Mức rủi ro{" "}
                        {(alert.score * 100).toFixed(0)}%
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      {ENTITY_TYPE_LABELS[alert.entity_type] ?? alert.entity_type} · Mã{" "}
                      <span className="font-mono">{alert.id.slice(0, 8)}</span>
                    </p>
                    {canTriage && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTriage(alert, "CONFIRMED")}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          Xác nhận gian lận
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTriage(alert, "FALSE_POSITIVE")}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Báo nhầm
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "M5" && (
        <div className="mt-4 space-y-4">
          <form onSubmit={handleAbsaPredict} className="space-y-2.5">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Nhập nhận xét của khách hàng để phân tích cảm xúc theo 5 tiêu chí sản phẩm
            </label>
            <textarea
              rows={3}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700"
              placeholder="Ví dụ: Vải dày dặn mát tay, form chuẩn nhưng giao hơi chậm..."
            />
            <button
              type="submit"
              disabled={absaLoading}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-900"
            >
              {absaLoading ? "Đang phân tích..." : "Phân tích đánh giá"}
            </button>
          </form>

          {absaError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
              {absaError}
            </p>
          )}

          {absaResult && (
            <div className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="text-sm leading-relaxed">
                {renderHighlightedReview(reviewText, absaResult.aspects)}
              </div>
              <div className="grid gap-2 sm:grid-cols-5">
                {absaResult.aspects.map((a) => (
                  <div
                    key={a.aspect}
                    className="rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800"
                  >
                    <div className="font-medium">{ASPECT_LABELS[a.aspect] ?? a.aspect}</div>
                    <div className="mt-1 flex items-center justify-between">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          a.sentiment === "NEG"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                            : a.sentiment === "POS"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                        }`}
                      >
                        {SENTIMENT_LABELS[a.sentiment] ?? a.sentiment}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {(a.detect_prob * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "M2" && (
        <div className="mt-4 space-y-4">
          {forecastProducts.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Chọn nhanh sản phẩm bán chạy:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {forecastProducts.map((opt) => (
                  <button
                    key={opt.productId}
                    type="button"
                    onClick={() => void fetchForecastById(opt.productId)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      productIdInput === opt.productId
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    {opt.sku} · {opt.productName.slice(0, 28)}
                    {opt.productName.length > 28 ? "…" : ""}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleForecastLookup} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={productIdInput}
              onChange={(e) => setProductIdInput(e.target.value)}
              placeholder="Hoặc dán mã sản phẩm để tra cứu..."
              className="min-w-[260px] flex-1 rounded-xl border border-zinc-300 bg-transparent px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700"
            />
            <button
              type="submit"
              disabled={forecastLoading}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-900"
            >
              {forecastLoading ? "Đang tra cứu..." : "Xem dự báo 28 ngày"}
            </button>
          </form>

          {forecastError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
              {forecastError}
            </p>
          )}

          {forecastResult && (
            <div className="grid gap-3 rounded-xl border border-zinc-200 p-4 text-xs sm:grid-cols-4 dark:border-zinc-800">
              <div>
                <div className="text-zinc-500">Sản phẩm</div>
                <div className="mt-1 font-semibold">{forecastResult.product_name}</div>
                <div className="mt-0.5 text-[10px] text-zinc-500">
                  Nguồn: {FORECAST_SOURCE_LABELS[forecastResult.source] ?? "Dự báo hệ thống"}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Dự báo 28 ngày (Thấp / Dự kiến / Cao)</div>
                <div className="mt-1 font-mono text-sm font-semibold">
                  {forecastResult.forecast_28d_q10} / {forecastResult.forecast_28d_q50} /{" "}
                  {forecastResult.forecast_28d_q90} sp
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Doanh thu dự kiến</div>
                <div className="mt-1 text-sm font-semibold text-emerald-600">
                  {formatVnd(forecastResult.projected_revenue_q50_vnd)}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Sức bán 7 ngày qua</div>
                <div className="mt-1 font-mono text-sm font-semibold">
                  {forecastResult.units_sold_7d} sp
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
