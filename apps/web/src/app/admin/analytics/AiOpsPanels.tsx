"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  MessageSquareText,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { formatVnd } from "@/lib/format";
import {
  type ChannelReturnBreakdownItem,
  formatCompactVnd,
  formatPct,
  numberFormatter,
} from "./types";

type AbsaPredictResponse = components["schemas"]["AbsaPredictResponse"];
type AspectPrediction = components["schemas"]["AspectPrediction"];
type ProductForecastResponse = components["schemas"]["ProductForecastResponse"];
type VocQcSummaryResponse = components["schemas"]["VocQcSummaryResponse"];
type TriageStatus = "CONFIRMED" | "FALSE_POSITIVE";

export interface SecurityAlertSummary {
  id: string;
  short_id?: string | null;
  entity_type: string;
  order_code?: string | null;
  order_total_vnd?: number | null;
  order_channel?: string | null;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  anomaly_type: string;
  severity: string;
  score: number;
  status: string;
  scored_at?: string;
  explanation_json: Record<string, unknown> | null;
}

export interface OperationalHealthRates {
  cancelRatePct: number;
  returnRatePct: number;
  paymentFailureRatePct: number;
}

export interface ForecastProductOption {
  productId: string;
  sku: string;
  productName: string;
}

interface AiOpsPanelsProps {
  alerts: SecurityAlertSummary[];
  operationalRates?: OperationalHealthRates | null;
  returnReasonsByChannel?: ChannelReturnBreakdownItem[];
  forecastProducts?: ForecastProductOption[];
  selectedProductId?: string | null;
  refreshTick?: number;
  onAlertUpdated?: () => void;
}

const ASPECT_LABELS: Record<string, string> = {
  chat_lieu: "Chất liệu",
  kieu_dang: "Kiểu dáng",
  kich_co: "Kích cỡ",
  gia_ca: "Giá cả",
  dich_vu: "Dịch vụ",
};

const ASPECT_QA_PLAYBOOK: Record<string, string> = {
  kich_co: "Rà soát bảng quy đổi size & bổ sung thông số đo thực tế trên trang sản phẩm.",
  chat_lieu: "Kiểm tra lô vải nhập gần nhất và cập nhật mô tả độ dày/co giãn chất liệu.",
  gia_ca: "Đánh giá lại mức giá bán so với đối thủ và cân nhắc gói combo ưu đãi.",
  dich_vu: "Kiểm tra thời gian bàn giao đơn vị vận chuyển và quy cách đóng gói.",
  kieu_dang: "Đối chiếu hình ảnh sản phẩm thực tế với ảnh mẫu để giảm kỳ vọng sai lệch.",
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

const SEVERITY_LABELS: Record<string, string> = {
  CRITICAL: "Nghiêm trọng",
  HIGH: "Cao",
  MEDIUM: "Trung bình",
  LOW: "Thấp",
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

const ANOMALY_SOP_PLAYBOOK: Record<string, string> = {
  cod_refusal_ring:
    "Gọi xác nhận lại số điện thoại & địa chỉ giao; yêu cầu đặt cọc 30% hoặc chuyển thanh toán trả trước trước khi xuất kho.",
  pos_discount_anomaly:
    "Đối chiếu hóa đơn POS và camera quầy tại chi nhánh; xác minh quyền phê duyệt chiết khấu của ca thu ngân.",
  pos_discount_abuse:
    "Đối chiếu hóa đơn POS và camera quầy tại chi nhánh; xác minh quyền phê duyệt chiết khấu của ca thu ngân.",
  contextual_pos_discount:
    "Đối chiếu hóa đơn POS và camera quầy tại chi nhánh; xác minh quyền phê duyệt chiết khấu của ca thu ngân.",
  voucher_abuse:
    "Kiểm tra các đơn tách cùng tài khoản hoặc thiết bị trong 15 phút; thu hồi mã ưu đãi nếu vượt hạn mức mỗi khách.",
  voucher_splitting_race:
    "Kiểm tra các đơn tách cùng tài khoản hoặc thiết bị trong 15 phút; thu hồi mã ưu đãi nếu vượt hạn mức mỗi khách.",
  slow_drift_shrinkage:
    "Lập phiếu kiểm kê đột xuất tuyến điều chuyển liên kho và đối chiếu biên bản bàn giao gần nhất.",
  inventory_shrinkage:
    "Lập phiếu kiểm kê đột xuất tuyến điều chuyển liên kho và đối chiếu biên bản bàn giao gần nhất.",
};

const FEATURE_LABELS: Record<string, string> = {
  user_order_burst_15m: "Tần suất đặt đơn (15 phút)",
  voucher_discount_ratio: "Tỷ lệ giảm giá mã ưu đãi",
  ip_cod_refusal_rate_30d: "Tỷ lệ bom hàng COD theo IP (30 ngày)",
  order_value_vnd: "Giá trị đơn hàng",
  transfer_discrepancy_cusum: "Chênh lệch điều chuyển tích lũy",
  warehouse_shrinkage_rate: "Tỷ lệ hao hụt kho",
  cashier_discount_zscore_30d: "Độ lệch chiết khấu thu ngân (30 ngày)",
  discount_vnd: "Mức chiết khấu",
  ip_prior_orders_30d: "Số đơn cùng IP (30 ngày)",
  addr_prior_unique_users_30d: "Số tài khoản trùng địa chỉ (30 ngày)",
  user_orders_10m: "Số đơn trong 10 phút",
  cashier_discount_ratio: "Tỷ lệ chiết khấu thu ngân",
};

const ENTITY_TYPE_LABELS: Record<string, string> = {
  order: "Đơn hàng",
  pos_order: "Đơn tại quầy",
  voucher_redemption: "Lượt dùng mã giảm giá",
  warehouse: "Kho hàng",
};

const FORECAST_SOURCE_LABELS: Record<string, string> = {
  m2_batch_insight: "Dự báo định kỳ",
  velocity_7d_fallback: "Ước tính nhanh theo sức bán 7 ngày",
  velocity_fallback: "Ước tính nhanh theo sức bán 7 ngày",
};

function extractReasonVi(explanation: Record<string, unknown> | null): string {
  const raw = explanation?.reason_vi;
  if (typeof raw === "string" && raw.trim().length > 0) return raw;
  return "Phát hiện sai lệch hành vi bất thường so với phân phối lịch sử.";
}

function extractTopFeatures(explanation: Record<string, unknown> | null): string[] {
  const raw = explanation?.top_features;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string").slice(0, 4);
}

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
  operationalRates = null,
  returnReasonsByChannel = [],
  forecastProducts = [],
  selectedProductId = null,
  refreshTick = 0,
  onAlertUpdated,
}: AiOpsPanelsProps) {
  const [activeTab, setActiveTab] = useState<"M4" | "M5" | "M2">("M4");

  // Slide-over Drawer for Fraud Alert Inspection (with Prev/Next triage)
  const [drawerAlertIdx, setDrawerAlertIdx] = useState<number | null>(null);

  // Fraud triage state
  const [triageBusyId, setTriageBusyId] = useState<string | null>(null);
  const [triageFeedback, setTriageFeedback] = useState<{
    kind: "ok" | "conflict" | "error";
    message: string;
  } | null>(null);

  // VoC & Product QC summary state
  const [vocSummary, setVocSummary] = useState<VocQcSummaryResponse | null>(null);
  const [vocLoading, setVocLoading] = useState(true);
  const [vocError, setVocError] = useState<string | null>(null);
  const [selectedAspectFilter, setSelectedAspectFilter] = useState<string>("ALL");

  // Manual 1-review live analyzer
  const [reviewText, setReviewText] = useState(
    "Vải mỏng hơi nhăn nhưng form đẹp và giao hàng nhanh, đóng gói kỹ.",
  );
  const [absaLoading, setAbsaLoading] = useState(false);
  const [absaResult, setAbsaResult] = useState<AbsaPredictResponse | null>(null);
  const [absaError, setAbsaError] = useState<string | null>(null);

  // Manual forecast lookup tab state
  const [productIdInput, setProductIdInput] = useState("");
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastResult, setForecastResult] = useState<ProductForecastResponse | null>(null);
  const [forecastError, setForecastError] = useState<string | null>(null);

  const visibleAlerts = useMemo(() => alerts.slice(0, 10), [alerts]);
  const activeDrawerAlert =
    drawerAlertIdx !== null ? visibleAlerts[drawerAlertIdx] ?? null : null;

  useEffect(() => {
    if (drawerAlertIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerAlertIdx(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerAlertIdx]);

  useEffect(() => {
    const controller = new AbortController();
    setVocLoading(true);
    setVocError(null);
    fetch("/api/backend/api/v1/analytics/voc-qc?limit=15", {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as VocQcSummaryResponse;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setVocSummary(data);
          setVocLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setVocError(
            err instanceof Error
              ? `Chưa tải được dữ liệu tổng hợp đánh giá (${err.message}).`
              : "Chưa tải được dữ liệu tổng hợp đánh giá.",
          );
          setVocLoading(false);
        }
      });
    return () => controller.abort();
  }, [refreshTick]);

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
      const refLabel = alert.order_code || `#${alert.short_id ?? alert.id.slice(-8)}`;
      setTriageFeedback({
        kind: "ok",
        message:
          nextStatus === "CONFIRMED"
            ? `Đã ghi nhận "${ALERT_STATUS_LABELS[nextStatus]}" cho ${refLabel} vào nhật ký kiểm toán.`
            : `Đã đánh dấu "${ALERT_STATUS_LABELS[nextStatus]}" cho ${refLabel} và lưu vào nhật ký kiểm toán.`,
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

  const filteredQcAlerts = useMemo(() => {
    const items = vocSummary?.qc_alerts ?? [];
    if (selectedAspectFilter === "ALL") return items;
    return items.filter((item) => item.aspect_key === selectedAspectFilter);
  }, [vocSummary, selectedAspectFilter]);

  const openAlertsCount = useMemo(
    () =>
      alerts.filter((a) => {
        const st = a.status.toUpperCase();
        return st === "OPEN" || st === "REVIEWING";
      }).length,
    [alerts],
  );

  return (
    <div className="space-y-6">
      {/* Return & Cancellation Analysis by Channel (P1 Fashion Risk Panel) */}
      {returnReasonsByChannel.length > 0 && (
        <section className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <RotateCcw className="h-4 w-4 text-rose-600" />
                Phân tích Hủy &amp; Hoàn hàng theo Kênh bán
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Tách biệt hoàn do lỗi sản phẩm và hoàn không lỗi (đổi ý / nhầm size) · Ngưỡng chuẩn
                thời trang VN: ≤12% tốt, &gt;20% cảnh báo
              </p>
            </div>
            <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
              Theo kỳ lọc hiện tại
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                <tr>
                  <th className="py-2">Kênh</th>
                  <th className="py-2 text-right">Tổng đơn</th>
                  <th className="py-2 text-right">Tỷ lệ hủy</th>
                  <th className="py-2 text-right">Tỷ lệ hoàn</th>
                  <th className="py-2 text-right">Hoàn lỗi SP</th>
                  <th className="py-2 text-right">Đổi ý / Size</th>
                  <th className="py-2 text-right">Tiền hoàn (₫)</th>
                  <th className="py-2 text-right">Đánh giá</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {returnReasonsByChannel.map((row) => {
                  const combined = row.cancel_rate_pct + row.return_rate_pct;
                  const badge =
                    combined <= 12
                      ? {
                          label: "Kiểm soát tốt",
                          cls: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300",
                        }
                      : combined <= 20
                        ? {
                            label: "Theo dõi",
                            cls: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300",
                          }
                        : {
                            label: "Cảnh báo cao",
                            cls: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300",
                          };
                  return (
                    <tr key={row.channel} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                      <td className="py-2.5">
                        <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                          {row.channel}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-medium tabular-nums">
                        {numberFormatter.format(row.total_orders)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {formatPct(row.cancel_rate_pct)}
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">
                        {formatPct(row.return_rate_pct)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">
                        {numberFormatter.format(row.defective_returns)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                        {numberFormatter.format(row.non_defective_returns)}
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">
                        {formatCompactVnd(row.refund_vnd)}
                      </td>
                      <td className="py-2.5 text-right">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Unified AI Operations Center (Fraud + VoC/QC + Quick Forecast) */}
      <section
        id="ai-ops-center"
        className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Trung tâm Kiểm duyệt Rủi ro &amp; Chất lượng sản phẩm
            </h2>
            <p className="text-xs text-zinc-500">
              Bấm vào cảnh báo để mở ngăn kéo đối chiếu nhanh, duyệt liên tiếp bằng nút Trước / Sau
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-zinc-100 p-1 text-xs font-medium dark:bg-zinc-950">
            <button
              type="button"
              onClick={() => {
                setActiveTab("M4");
                setTriageFeedback(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === "M4"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-white"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
              Kiểm duyệt gian lận
              {openAlertsCount > 0 && (
                <span className="rounded-full bg-rose-100 px-1.5 py-0.2 text-[10px] font-semibold text-rose-700 tabular-nums dark:bg-rose-950 dark:text-rose-300">
                  {openAlertsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("M5")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === "M5"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-white"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5 text-indigo-600" />
              Phân tích đánh giá &amp; QC
              {vocSummary && vocSummary.flagged_qc_rows > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800 tabular-nums dark:bg-amber-950 dark:text-amber-300">
                  {vocSummary.flagged_qc_rows}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("M2")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === "M2"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-white"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
              Tra cứu dự báo
            </button>
          </div>
        </div>

        {/* SUB-TAB 1: ACTIONABLE FRAUD TABLE + SLIDE-OVER TRIAGE DRAWER */}
        {activeTab === "M4" && (
          <div className="mt-4 space-y-4">
            {operationalRates && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Tỷ lệ hủy đơn</span>
                    <span className="text-[10px] text-zinc-400">Toàn hệ thống</span>
                  </div>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {operationalRates.cancelRatePct.toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Tỷ lệ hoàn / trả hàng</span>
                    <span className="text-[10px] text-zinc-400">Toàn hệ thống</span>
                  </div>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {operationalRates.returnRatePct.toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Tỷ lệ lỗi thanh toán</span>
                    <span className="text-[10px] text-zinc-400">Toàn hệ thống</span>
                  </div>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {operationalRates.paymentFailureRatePct.toFixed(1)}%
                  </p>
                </div>
              </div>
            )}

            {triageFeedback && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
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

            {visibleAlerts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-xs text-zinc-500 dark:border-zinc-700">
                Không có cảnh báo gian lận nào cần kiểm duyệt.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-200/80 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
                    <tr>
                      <th className="px-4 py-2.5">Loại cảnh báo &amp; Đối tượng</th>
                      <th className="px-3 py-2.5">Kênh / Kho</th>
                      <th className="px-3 py-2.5 text-right">Giá trị</th>
                      <th className="px-3 py-2.5 text-right">Độ tin cậy</th>
                      <th className="px-3 py-2.5">Trạng thái</th>
                      <th className="px-4 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {visibleAlerts.map((alert, idx) => {
                      const statusUpper = alert.status.toUpperCase();
                      const sevUpper = alert.severity.toUpperCase();
                      const isHigh = sevUpper === "HIGH" || sevUpper === "CRITICAL";
                      const distinctCode =
                        alert.entity_type === "warehouse" && alert.warehouse_code
                          ? alert.warehouse_code
                          : alert.order_code || `#${alert.short_id ?? alert.id.slice(-8)}`;
                      return (
                        <tr
                          key={alert.id}
                          onClick={() => setDrawerAlertIdx(idx)}
                          className="cursor-pointer transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {ANOMALY_TYPE_LABELS[alert.anomaly_type] ?? alert.anomaly_type}
                            </p>
                            <p className="mt-0.5 text-[11px] text-zinc-500">
                              <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
                                {ENTITY_TYPE_LABELS[alert.entity_type] ?? alert.entity_type}{" "}
                                {distinctCode}
                              </span>
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap gap-1">
                              {alert.order_channel && (
                                <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                  {alert.order_channel}
                                </span>
                              )}
                              {alert.warehouse_code && (
                                <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                  {alert.warehouse_code}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-medium tabular-nums">
                            {alert.order_total_vnd !== null && alert.order_total_vnd !== undefined
                              ? formatVnd(alert.order_total_vnd)
                              : "—"}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isHigh
                                  ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300"
                                  : "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300"
                              }`}
                            >
                              {SEVERITY_LABELS[sevUpper] ?? sevUpper} ·{" "}
                              {(alert.score * 100).toFixed(0)}%
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                              {ALERT_STATUS_LABELS[statusUpper] ?? statusUpper}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDrawerAlertIdx(idx);
                              }}
                              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                            >
                              Kiểm tra →
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: AUTOMATED VOICE OF CUSTOMER (VoC) & PRODUCT QC */}
        {activeTab === "M5" && (
          <div className="mt-4 space-y-5">
            {vocError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                {vocError}
              </div>
            )}

            {vocLoading && !vocSummary ? (
              <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-xs text-zinc-500 dark:border-zinc-700">
                Đang tổng hợp dữ liệu đánh giá khách hàng toàn cửa hàng...
              </div>
            ) : vocSummary ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p className="text-zinc-600 dark:text-zinc-400">
                    Hệ thống tự động quét{" "}
                    <span className="font-semibold tabular-nums text-zinc-900 dark:text-white">
                      {numberFormatter.format(vocSummary.analyzed_reviews)}
                    </span>{" "}
                    / {numberFormatter.format(vocSummary.total_reviews)} đánh giá trên{" "}
                    <span className="font-semibold tabular-nums text-zinc-900 dark:text-white">
                      {numberFormatter.format(vocSummary.total_qc_rows)}
                    </span>{" "}
                    hạng mục sản phẩm.
                  </p>
                  {selectedAspectFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setSelectedAspectFilter("ALL")}
                      className="rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
                    >
                      Đang lọc: {ASPECT_LABELS[selectedAspectFilter] ?? selectedAspectFilter} · Xem
                      tất cả
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {vocSummary.aspect_scorecard.map((card) => {
                    const isSelected = selectedAspectFilter === card.aspect_key;
                    const isDimmed = selectedAspectFilter !== "ALL" && !isSelected;
                    return (
                      <button
                        key={card.aspect_key}
                        type="button"
                        onClick={() =>
                          setSelectedAspectFilter((prev) =>
                            prev === card.aspect_key ? "ALL" : card.aspect_key,
                          )
                        }
                        className={`rounded-xl border p-3.5 text-left transition ${
                          isSelected
                            ? "border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-500/30 dark:bg-indigo-950/30"
                            : "border-zinc-200/80 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700"
                        } ${isDimmed ? "opacity-55" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold">
                            {ASPECT_LABELS[card.aspect_key] ?? card.aspect_key}
                          </span>
                          {card.flagged_products_count > 0 && (
                            <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 tabular-nums dark:bg-rose-950 dark:text-rose-300">
                              {card.flagged_products_count} QC
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {card.pos_pct.toFixed(0)}%{" "}
                          <span className="text-[11px] font-normal text-zinc-500">tích cực</span>
                        </p>
                        <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                          <div
                            className="h-full bg-emerald-500"
                            style={{ width: `${card.pos_pct}%` }}
                          />
                          <div
                            className="h-full bg-amber-400"
                            style={{ width: `${card.neu_pct}%` }}
                          />
                          <div
                            className="h-full bg-rose-500"
                            style={{ width: `${card.neg_pct}%` }}
                          />
                        </div>
                        <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                          {card.n_neg} tiêu cực / {card.n_active} lượt ({card.neg_pct.toFixed(1)}%)
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                    <h3 className="text-sm font-semibold">
                      Sản phẩm cần rà soát chất lượng (QC) từ phản hồi thực tế
                    </h3>
                    <span className="text-xs tabular-nums text-zinc-500">
                      {filteredQcAlerts.length} hạng mục có phản hồi tiêu cực
                    </span>
                  </div>
                  {filteredQcAlerts.length === 0 ? (
                    <p className="p-4 text-xs text-zinc-500">
                      Không có sản phẩm nào ghi nhận phản hồi tiêu cực ở tiêu chí này.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
                          <tr>
                            <th className="px-4 py-2.5">Sản phẩm</th>
                            <th className="px-3 py-2.5">Tiêu chí</th>
                            <th className="px-3 py-2.5 text-right">Phản hồi xấu</th>
                            <th className="px-3 py-2.5">Mức độ</th>
                            <th className="px-4 py-2.5">Trích dẫn khách hàng &amp; Hành động QA</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {filteredQcAlerts.slice(0, 8).map((item) => {
                            const lvl = item.qc_alert_level.toUpperCase();
                            const isFlagged = lvl !== "OK";
                            return (
                              <tr
                                key={`${item.product_id}-${item.aspect_key}`}
                                className="align-top hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                              >
                                <td className="px-4 py-3">
                                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {item.product_name}
                                  </p>
                                  {item.spu_code && (
                                    <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                                      {item.spu_code}
                                    </p>
                                  )}
                                </td>
                                <td className="px-3 py-3 font-medium">
                                  {ASPECT_LABELS[item.aspect_key] ?? item.aspect_key}
                                </td>
                                <td className="px-3 py-3 text-right tabular-nums">
                                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                                    {item.n_neg}/{item.n_active}
                                  </span>
                                  <p className="text-[10px] text-zinc-500">
                                    ({(item.eb_neg_rate * 100).toFixed(1)}%)
                                  </p>
                                </td>
                                <td className="px-3 py-3">
                                  <span
                                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      lvl === "HIGH"
                                        ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300"
                                        : isFlagged
                                          ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300"
                                          : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                                    }`}
                                  >
                                    {lvl === "HIGH"
                                      ? "Ưu tiên xử lý"
                                      : isFlagged
                                        ? "Cần kiểm tra QC"
                                        : "Theo dõi"}
                                  </span>
                                </td>
                                <td className="px-4 py-3">
                                  {item.sample_comments && item.sample_comments.length > 0 && (
                                    <p className="italic text-zinc-700 dark:text-zinc-300">
                                      “{item.sample_comments[0]}”
                                    </p>
                                  )}
                                  <p className="mt-1 text-[11px] text-indigo-700 dark:text-indigo-300">
                                    →{" "}
                                    {ASPECT_QA_PLAYBOOK[item.aspect_key] ??
                                      "Kiểm tra mẫu sản phẩm và phản hồi trực tiếp khách hàng."}
                                  </p>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : null}

            <details className="group rounded-xl border border-zinc-200 bg-zinc-50/60 dark:border-zinc-800 dark:bg-zinc-950/60">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  Thử nghiệm phân tích nhanh 1 nhận xét mới (không lưu vào hệ thống)
                </span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition group-open:rotate-180" />
              </summary>
              <div className="space-y-4 border-t border-zinc-200 p-4 dark:border-zinc-800">
                <form onSubmit={handleAbsaPredict} className="space-y-2.5">
                  <textarea
                    rows={2}
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
                    placeholder="Ví dụ: Vải dày dặn mát tay, form chuẩn nhưng giao hơi chậm..."
                  />
                  <button
                    type="submit"
                    disabled={absaLoading}
                    className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-900"
                  >
                    {absaLoading ? "Đang phân tích..." : "Phân tích nhận xét mẫu"}
                  </button>
                </form>

                {absaError && (
                  <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                    {absaError}
                  </p>
                )}

                {absaResult && (
                  <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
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
                            <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                              {(a.detect_prob * 100).toFixed(0)}%
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </details>
          </div>
        )}

        {/* SUB-TAB 3: DEMAND FORECAST QUICK LOOKUP */}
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
                          : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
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
                placeholder="Hoặc dán mã định danh sản phẩm để tra cứu..."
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
              <div className="space-y-3 rounded-xl border border-zinc-200 p-4 text-xs dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{forecastResult.product_name}</div>
                    <div className="text-[11px] text-zinc-500">
                      Nguồn:{" "}
                      {FORECAST_SOURCE_LABELS[forecastResult.source] ?? forecastResult.source}
                    </div>
                  </div>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    Khung {forecastResult.horizon_days} ngày
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950">
                    <div className="text-[11px] text-zinc-500">Dự kiến bán (28 ngày)</div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {numberFormatter.format(forecastResult.forecast_28d_q50)} sp
                    </div>
                    <div className="text-[10px] tabular-nums text-zinc-500">
                      Biên độ: {forecastResult.forecast_28d_q10} – {forecastResult.forecast_28d_q90}{" "}
                      sp
                    </div>
                  </div>
                  <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950">
                    <div className="text-[11px] text-zinc-500">Sức bán 7 ngày gần nhất</div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {numberFormatter.format(forecastResult.units_sold_7d)} sp
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {forecastResult.is_fallback ? "Ước tính nhanh" : "Dự báo định kỳ"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950">
                    <div className="text-[11px] text-zinc-500">Doanh thu dự kiến (28 ngày)</div>
                    <div className="mt-0.5 text-base font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                      {formatVnd(forecastResult.projected_revenue_q50_vnd)}
                    </div>
                    <div className="text-[10px] text-zinc-500">Tính theo mức bán dự kiến</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Slide-Over Inspection Drawer for Fraud Alert Triage (Prev / Next) */}
      {activeDrawerAlert && drawerAlertIdx !== null && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setDrawerAlertIdx(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết kiểm duyệt cảnh báo gian lận"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
          >
            {(() => {
              const alert = activeDrawerAlert;
              const statusUpper = alert.status.toUpperCase();
              const sevUpper = alert.severity.toUpperCase();
              const isHigh = sevUpper === "HIGH" || sevUpper === "CRITICAL";
              const canTriage = statusUpper === "OPEN" || statusUpper === "REVIEWING";
              const busy = triageBusyId === alert.id;
              const features = extractTopFeatures(alert.explanation_json);
              const playbook =
                ANOMALY_SOP_PLAYBOOK[alert.anomaly_type] ??
                "Kiểm tra lịch sử đơn hàng, thông tin khách hàng và đối chiếu chứng từ liên quan trước khi duyệt.";
              const distinctCode =
                alert.entity_type === "warehouse" && alert.warehouse_code
                  ? alert.warehouse_code
                  : alert.order_code || `#${alert.short_id ?? alert.id.slice(-8)}`;

              return (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isHigh
                              ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950 dark:text-rose-300"
                              : "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950 dark:text-amber-300"
                          }`}
                        >
                          {SEVERITY_LABELS[sevUpper] ?? sevUpper} · {(alert.score * 100).toFixed(0)}
                          %
                        </span>
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {ALERT_STATUS_LABELS[statusUpper] ?? statusUpper}
                        </span>
                      </div>
                      <h3 className="mt-2 text-base font-bold">
                        {ANOMALY_TYPE_LABELS[alert.anomaly_type] ?? alert.anomaly_type}
                      </h3>
                      <p className="mt-0.5 font-mono text-xs text-zinc-500">
                        {ENTITY_TYPE_LABELS[alert.entity_type] ?? alert.entity_type} {distinctCode}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={drawerAlertIdx <= 0}
                        onClick={() => setDrawerAlertIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
                        aria-label="Cảnh báo trước"
                        className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 disabled:opacity-35 dark:border-zinc-700 dark:text-zinc-300"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={drawerAlertIdx >= visibleAlerts.length - 1}
                        onClick={() =>
                          setDrawerAlertIdx((i) =>
                            i !== null && i < visibleAlerts.length - 1 ? i + 1 : i,
                          )
                        }
                        aria-label="Cảnh báo tiếp theo"
                        className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 disabled:opacity-35 dark:border-zinc-700 dark:text-zinc-300"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawerAlertIdx(null)}
                        aria-label="Đóng ngăn kéo kiểm duyệt"
                        className="ml-1 rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-5 flex-1 space-y-4 text-xs">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                        <p className="text-[11px] text-zinc-500">Kênh bán</p>
                        <p className="mt-1 font-mono font-semibold">
                          {alert.order_channel ?? "Nội bộ"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                        <p className="text-[11px] text-zinc-500">Kho / Chi nhánh</p>
                        <p className="mt-1 font-mono font-semibold">
                          {alert.warehouse_code ?? "—"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                        <p className="text-[11px] text-zinc-500">Giá trị đơn</p>
                        <p className="mt-1 font-semibold tabular-nums">
                          {alert.order_total_vnd !== null && alert.order_total_vnd !== undefined
                            ? formatVnd(alert.order_total_vnd)
                            : "—"}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-zinc-200/80 p-4 dark:border-zinc-800">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                        Lý do hệ thống cảnh báo
                      </p>
                      <p className="mt-1.5 leading-relaxed text-zinc-700 dark:text-zinc-300">
                        {extractReasonVi(alert.explanation_json)}
                      </p>
                      {features.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {features.map((feat) => (
                            <span
                              key={feat}
                              className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                            >
                              {FEATURE_LABELS[feat] ?? feat}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 dark:border-indigo-950 dark:bg-indigo-950/30">
                      <p className="flex items-center gap-1.5 font-semibold text-indigo-800 dark:text-indigo-300">
                        <ClipboardList className="h-4 w-4" />
                        Quy trình xử lý khuyến nghị (SOP)
                      </p>
                      <p className="mt-1.5 leading-relaxed text-indigo-900/90 dark:text-indigo-200/90">
                        {playbook}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>
                        Cảnh báo {drawerAlertIdx + 1} / {visibleAlerts.length}
                      </span>
                      <span>Ghi nhận tự động vào nhật ký kiểm toán</span>
                    </div>
                    {canTriage && (
                      <div className="mt-3 grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTriage(alert, "CONFIRMED")}
                          className="rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          {busy ? "Đang lưu..." : "Xác nhận gian lận"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTriage(alert, "FALSE_POSITIVE")}
                          className="rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Đánh dấu báo nhầm
                        </button>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </aside>
        </div>
      )}
    </div>
  );
}
