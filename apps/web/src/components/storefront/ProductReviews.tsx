"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { MessageSquareQuote, Sparkles, Star } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { useAuthSession } from "@/lib/auth-session";

type AbsaResponse = components["schemas"]["AbsaPredictResponse"];
type AspectSummaryResponse = components["schemas"]["AspectSummaryResponse"];

interface ReviewItem {
  id: string;
  product_id: string;
  rating: number;
  comment: string;
  verified_purchase: boolean;
  author_masked: string;
  created_at: string;
}

interface ReviewList {
  items: ReviewItem[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

const TEXTAREA_CLASS =
  "w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none";

const ASPECT_LABELS: Record<string, string> = {
  chat_lieu: "Chất liệu",
  kieu_dang: "Kiểu dáng",
  kich_co: "Kích cỡ",
  gia_ca: "Giá cả",
  dich_vu: "Dịch vụ",
};

const ASPECT_KEYWORDS: Record<string, readonly string[]> = {
  chat_lieu: ["vải", "chất liệu", "chất vải", "cotton", "denim", "lụa", "len", "mềm", "mỏng", "dày", "nhăn", "mát"],
  kieu_dang: ["kiểu dáng", "form", "phom", "dáng", "mẫu", "màu", "thiết kế", "đẹp", "xinh", "tôn dáng", "thanh lịch"],
  kich_co: ["size", "kích cỡ", "vừa", "rộng", "chật", "dài", "ngắn", "nhỏ", "lớn", "mặc vừa"],
  gia_ca: ["giá", "tiền", "rẻ", "đắt", "hợp lý", "xứng đáng", "ưu đãi", "sale"],
  dich_vu: ["giao hàng", "đóng gói", "tư vấn", "shop", "cửa hàng", "nhanh", "đổi trả", "hỗ trợ", "phục vụ", "dịch vụ"],
};

function matchesAspect(comment: string, aspectKey: string): boolean {
  const kws = ASPECT_KEYWORDS[aspectKey];
  if (!kws) return true;
  const low = comment.toLowerCase();
  return kws.some((kw) => low.includes(kw));
}

const SENTIMENT_LABELS: Record<string, { label: string; className: string }> = {
  POS: { label: "Tích cực", className: "text-emerald-700" },
  NEG: { label: "Cần cải thiện", className: "text-red-700" },
  NEU: { label: "Trung tính", className: "text-neutral-600" },
  NONE: { label: "Chưa rõ", className: "text-neutral-400" },
};

function Stars({
  rating,
  interactive = false,
  onChange,
}: {
  rating: number;
  interactive?: boolean;
  onChange?: (value: number) => void;
}) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} trên 5 sao`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <button
          key={value}
          type={interactive ? "button" : undefined}
          disabled={!interactive}
          onClick={interactive ? () => onChange?.(value) : undefined}
          aria-label={interactive ? `Chọn ${value} sao` : undefined}
          className={interactive ? "cursor-pointer p-0.5" : "cursor-default"}
        >
          <Star
            className={`h-4 w-4 ${
              value <= rating ? "fill-amber-400 text-amber-400" : "text-neutral-300"
            }`}
            aria-hidden="true"
          />
        </button>
      ))}
    </span>
  );
}

/**
 * Product review list + auth-gated submission form + contextual AI review summary
 * (rendered only when at least 1 customer review exists).
 */
export function ProductReviews({
  productId,
  productName,
  productSlug,
  onSummaryChange,
}: {
  productId: string;
  productName: string;
  productSlug: string;
  onSummaryChange?: (summary: { total: number; averageRating: number | null }) => void;
}) {
  const { user, checked: authChecked } = useAuthSession();
  const authLoading = !authChecked;
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const [absa, setAbsa] = useState<AbsaResponse | null>(null);
  const [absaLoading, setAbsaLoading] = useState(false);
  const [aspectSummary, setAspectSummary] = useState<AspectSummaryResponse | null>(null);
  const [selectedAspect, setSelectedAspect] = useState<string | null>(null);

  const loadPage = useCallback(
    async (targetPage: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoadError(null);
      }
      try {
        const res = await fetch(
          `/api/backend/api/v1/reviews-cms/products/${encodeURIComponent(productId)}/reviews?page=${targetPage}&page_size=5`,
          { credentials: "include", cache: "no-store" },
        );
        if (!res.ok) {
          if (!append) setLoadError("Không thể tải đánh giá sản phẩm lúc này.");
          return;
        }
        const data = (await res.json()) as ReviewList;
        setPage(data.page);
        setTotal(data.total);
        setTotalPages(data.total_pages);
        setItems((prev) => {
          const next = append ? [...prev, ...data.items] : data.items;
          const avg =
            next.length > 0
              ? Math.round((next.reduce((sum, r) => sum + r.rating, 0) / next.length) * 10) / 10
              : null;
          onSummaryChange?.({ total: data.total, averageRating: avg });
          return next;
        });
      } catch {
        if (!append) setLoadError("Không thể kết nối máy chủ đánh giá.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [productId, onSummaryChange],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setAbsa(null);
      setAspectSummary(null);
      setSelectedAspect(null);
      void loadPage(1, false);
      fetch(
        `/api/backend/api/v1/reviews-cms/products/${encodeURIComponent(productId)}/aspect-summary`,
        { credentials: "include", cache: "no-store", signal: controller.signal },
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((summary: AspectSummaryResponse | null) => {
          if (!controller.signal.aborted && summary && Array.isArray(summary.aspects)) {
            setAspectSummary(summary);
          }
        })
        .catch(() => undefined);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadPage, productId]);

  async function handleSummarizeReviews() {
    if (absaLoading || total <= 0) return;
    setAbsaLoading(true);
    try {
      const sampleText =
        items
          .map((r) => r.comment.trim())
          .filter(Boolean)
          .slice(0, 6)
          .join(" ")
          .slice(0, 1200) || productName;
      const { data } = await browserApi.POST("/api/v1/ai/absa/predict", {
        body: {
          text: sampleText,
          persist: false,
          product_id: productId,
        },
      });
      if (data) setAbsa(data);
    } catch {
      // Enhancement only: silently degrade when the model is unavailable.
    } finally {
      setAbsaLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    if (rating < 1) {
      setMessage({ tone: "err", text: "Vui lòng chọn số sao đánh giá." });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/backend/api/v1/reviews-cms/products/${encodeURIComponent(productId)}/reviews`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ rating, comment: comment.trim() }),
        },
      );
      if (res.status === 401) {
        setMessage({ tone: "err", text: "Vui lòng đăng nhập để gửi đánh giá." });
        return;
      }
      if (!res.ok) {
        setMessage({
          tone: "err",
          text:
            res.status === 409 || res.status === 422
              ? "Bạn đã đánh giá sản phẩm này hoặc chưa đủ điều kiện đánh giá."
              : "Không gửi được đánh giá lúc này.",
        });
        return;
      }
      setMessage({ tone: "ok", text: "Cảm ơn bạn! Đánh giá đã được ghi nhận." });
      setRating(0);
      setComment("");
      await loadPage(1, false);
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setSubmitting(false);
    }
  }

  const averageRating =
    items.length > 0
      ? (items.reduce((sum, r) => sum + r.rating, 0) / items.length).toFixed(1)
      : null;

  const loginHref = `/login?next=${encodeURIComponent(`/products/${productSlug}#reviews`)}`;
  const activeAspects = aspectSummary?.aspects.filter((a) => a.n_active > 0) ?? [];
  const hasAspectSummary = activeAspects.length > 0;

  return (
    <section id="reviews" className="scroll-mt-20 rounded-xl border border-neutral-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            Đánh giá sản phẩm
            <span className="ml-2 text-sm font-normal text-neutral-500">({total})</span>
          </h2>
          {averageRating && total > 0 ? (
            <div className="mt-1 flex items-center gap-2 text-xs text-neutral-600">
              <Stars rating={Math.round(Number(averageRating))} />
              <span className="font-semibold text-neutral-900 tabular-nums">
                {averageRating} / 5
              </span>
              <span className="text-neutral-400">·</span>
              <span>Hiển thị {items.length} / {total} đánh giá</span>
            </div>
          ) : null}
        </div>

        {total > 0 && !hasAspectSummary ? (
          <button
            type="button"
            onClick={() => void handleSummarizeReviews()}
            disabled={absaLoading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5 text-neutral-600" aria-hidden="true" />
            {absaLoading
              ? "Đang tổng hợp…"
              : absa
                ? "Cập nhật tóm tắt nhận xét"
                : "Tóm tắt nhận xét khách hàng"}
          </button>
        ) : null}
      </div>

      {hasAspectSummary && aspectSummary ? (
        <div
          aria-label="Điểm nổi bật từ khách đã mua"
          className="mt-4 rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
              <Sparkles className="h-3.5 w-3.5 text-neutral-700" aria-hidden="true" />
              Khách hàng nói gì về sản phẩm
            </p>
            <div className="flex items-center gap-2">
              {selectedAspect ? (
                <button
                  type="button"
                  onClick={() => setSelectedAspect(null)}
                  className="rounded-full border border-neutral-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
                >
                  Bỏ lọc
                </button>
              ) : null}
              <span className="text-[11px] text-neutral-500 tabular-nums">
                Tổng hợp từ {aspectSummary.review_count} khách đã mua
              </span>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {activeAspects.map((aspect) => {
              const label = ASPECT_LABELS[aspect.aspect_key] ?? aspect.aspect_key;
              const posPct = Math.round((aspect.n_pos / aspect.n_active) * 100);
              const neuPct = Math.round((aspect.n_neu / aspect.n_active) * 100);
              const negPct = Math.max(0, 100 - posPct - neuPct);
              const isSelected = selectedAspect === aspect.aspect_key;
              const isLowScore = posPct < 50;
              const isMidScore = posPct >= 50 && posPct < 70;
              const pctTextClass = isLowScore
                ? "text-amber-700"
                : isMidScore
                  ? "text-teal-700"
                  : "text-emerald-700";
              const barClass = isLowScore
                ? "bg-amber-500"
                : isMidScore
                  ? "bg-teal-600"
                  : "bg-emerald-600";
              const toneLabel = isLowScore
                ? "Cần lưu ý"
                : isMidScore
                  ? "Khá hài lòng"
                  : "Hài lòng";
              return (
                <button
                  key={aspect.aspect_key}
                  type="button"
                  aria-pressed={isSelected}
                  title={`${label}: ${posPct}% tích cực (${aspect.n_pos} tích cực, ${aspect.n_neu} trung lập, ${aspect.n_neg} góp ý)`}
                  onClick={() =>
                    setSelectedAspect((prev) =>
                      prev === aspect.aspect_key ? null : aspect.aspect_key,
                    )
                  }
                  className={`rounded-lg border px-3 py-2.5 text-left transition ${
                    isSelected
                      ? "border-neutral-900 bg-white ring-1 ring-neutral-900"
                      : "border-neutral-200/80 bg-white hover:border-neutral-400"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="truncate text-xs font-medium text-neutral-900">{label}</span>
                    <span className={`shrink-0 text-xs font-semibold tabular-nums ${pctTextClass}`}>
                      {posPct}%
                    </span>
                  </div>
                  <div
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-neutral-200/80"
                    role="img"
                    aria-label={`${label}: ${posPct}% tích cực, ${neuPct}% trung lập, ${negPct}% góp ý`}
                  >
                    {posPct > 0 ? (
                      <div
                        className={`h-full rounded-full transition-all ${barClass}`}
                        style={{ width: `${posPct}%` }}
                      />
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-[11px] text-neutral-500 tabular-nums">
                    {toneLabel} · {aspect.n_active} lượt nhắc
                  </p>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[11px] text-neutral-500">
            Chọn một khía cạnh để lọc nhanh các nhận xét liên quan bên dưới.
          </p>
        </div>
      ) : null}

      {absa && total > 0 ? (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
            <MessageSquareQuote className="h-3.5 w-3.5 text-neutral-600" aria-hidden="true" />
            Tổng hợp cảm nhận theo khía cạnh
          </p>
          <ul className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
            {absa.aspects.map((aspect) => {
              const tone = SENTIMENT_LABELS[aspect.sentiment] ?? SENTIMENT_LABELS.NONE;
              return (
                <li
                  key={`${aspect.aspect}-${aspect.class_id}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="text-neutral-600">
                    {ASPECT_LABELS[aspect.aspect] ?? aspect.aspect}
                  </span>
                  <span className={`font-semibold ${tone.className}`}>{tone.label}</span>
                </li>
              );
            })}
          </ul>
          {absa.inference_mode === "fallback_rule" ? (
            <p className="mt-2 text-[11px] text-neutral-500">
              Tổng hợp nhanh theo từ khóa phổ biến từ đánh giá khách hàng.
            </p>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <p className="mt-3 text-xs text-neutral-500">Đang tải đánh giá…</p>
      ) : loadError ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadPage(1, false);
            }}
            className="inline-flex min-h-[44px] items-center rounded-md border border-red-300 bg-white px-3 text-xs font-medium text-red-800 hover:bg-red-100"
          >
            Thử lại
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">
          Chưa có đánh giá nào cho sản phẩm này. Hãy là người đầu tiên chia sẻ cảm nhận sau khi mua
          hàng.
        </p>
      ) : (
        <>
          {(() => {
            const visibleItems = selectedAspect
              ? items.filter((r) => matchesAspect(r.comment ?? "", selectedAspect))
              : items;
            if (visibleItems.length === 0) {
              return (
                <div className="mt-4 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-xs text-neutral-600">
                  Chưa có nhận xét nào trong {items.length} đánh giá đang hiển thị đề cập đến{" "}
                  <strong>{ASPECT_LABELS[selectedAspect ?? ""] ?? selectedAspect}</strong>.{" "}
                  <button
                    type="button"
                    onClick={() => setSelectedAspect(null)}
                    className="font-semibold text-neutral-900 underline"
                  >
                    Hiện tất cả đánh giá
                  </button>
                </div>
              );
            }
            return (
              <ul className="mt-4 divide-y divide-neutral-100">
                {visibleItems.map((review) => (
                  <li key={review.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Stars rating={review.rating} />
                      <span className="font-medium text-neutral-900">{review.author_masked}</span>
                      {review.verified_purchase ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                          Đã mua hàng
                        </span>
                      ) : null}
                      <span className="ml-auto text-neutral-400">
                        {new Date(review.created_at).toLocaleDateString("vi-VN")}
                      </span>
                    </div>
                    {review.comment ? (
                      <p className="mt-1.5 text-sm leading-relaxed text-neutral-700">
                        {review.comment}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            );
          })()}

          {page < totalPages ? (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadPage(page + 1, true)}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-neutral-300 bg-white px-4 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
              >
                {loadingMore
                  ? "Đang tải thêm…"
                  : `Xem thêm đánh giá (${total - items.length} còn lại)`}
              </button>
            </div>
          ) : null}
        </>
      )}

      <div className="mt-5 border-t border-neutral-100 pt-4">
        {authLoading ? (
          <div className="h-12 animate-pulse rounded-lg bg-neutral-100" />
        ) : !user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-neutral-900">Viết đánh giá của bạn</p>
              <p className="mt-0.5 text-xs text-neutral-600">
                Đăng nhập tài khoản đã mua sản phẩm để chia sẻ nhận xét về chất liệu và kích cỡ.
              </p>
            </div>
            <Link
              href={loginHref}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700"
            >
              Đăng nhập để viết đánh giá
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            <p className="text-xs font-semibold text-neutral-800">Viết đánh giá của bạn</p>
            <Stars rating={rating} interactive onChange={setRating} />
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Chia sẻ cảm nhận về chất liệu, phom dáng, kích cỡ…"
              className={TEXTAREA_CLASS}
            />
            {message ? (
              <p
                role="status"
                className={
                  message.tone === "ok"
                    ? "rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                    : "rounded-md bg-red-50 px-3 py-2 text-xs text-red-800"
                }
              >
                {message.text}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
            >
              {submitting ? "Đang gửi…" : "Gửi đánh giá"}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
