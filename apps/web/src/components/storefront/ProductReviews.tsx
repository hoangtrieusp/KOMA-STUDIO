"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Star } from "lucide-react";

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

function Stars({ rating, interactive = false, onChange }: {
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
          className={interactive ? "cursor-pointer" : "cursor-default"}
        >
          <Star
            className={`h-3.5 w-3.5 ${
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
 * Product review list + submission form (`GET/POST /reviews-cms/products/{id}/reviews`).
 * Requires a signed-in customer; the backend verifies purchase eligibility.
 */
export function ProductReviews({ productId }: { productId: string }) {
  const [list, setList] = useState<ReviewList | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/backend/api/v1/reviews-cms/products/${encodeURIComponent(productId)}/reviews?page=1&page_size=5`,
        { credentials: "include", cache: "no-store" },
      );
      if (!res.ok) {
        setLoadError("Không thể tải đánh giá sản phẩm lúc này.");
        return;
      }
      setList((await res.json()) as ReviewList);
    } catch {
      setLoadError("Không thể kết nối máy chủ đánh giá.");
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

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
      await load();
    } catch {
      setMessage({ tone: "err", text: "Không thể kết nối máy chủ." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-5">
      <h2 className="text-sm font-semibold">
        Đánh giá sản phẩm
        {list ? <span className="ml-2 font-normal text-neutral-500">({list.total})</span> : null}
      </h2>

      {loading ? (
        <p className="mt-2 text-xs text-neutral-500">Đang tải đánh giá…</p>
      ) : loadError ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void load();
            }}
            className="inline-flex min-h-[44px] items-center rounded-md border border-red-300 bg-white px-3 text-xs font-medium text-red-800 hover:bg-red-100"
          >
            Thử lại
          </button>
        </div>
      ) : !list || list.items.length === 0 ? (
        <p className="mt-2 text-xs text-neutral-500">Chưa có đánh giá nào cho sản phẩm này.</p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100">
          {list.items.map((review) => (
            <li key={review.id} className="py-2.5">
              <div className="flex items-center gap-2 text-xs">
                <Stars rating={review.rating} />
                <span className="font-medium">{review.author_masked}</span>
                {review.verified_purchase ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    Đã mua
                  </span>
                ) : null}
                <span className="ml-auto text-neutral-400">
                  {new Date(review.created_at).toLocaleDateString("vi-VN")}
                </span>
              </div>
              {review.comment ? (
                <p className="mt-1 text-sm text-neutral-700">{review.comment}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-2 border-t border-neutral-100 pt-4">
        <p className="text-xs font-medium text-neutral-600">Viết đánh giá của bạn</p>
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
          className="min-h-[40px] rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
        >
          {submitting ? "Đang gửi…" : "Gửi đánh giá"}
        </button>
      </form>
    </section>
  );
}
