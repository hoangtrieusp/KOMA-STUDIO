"use client";

import { useEffect, useState } from "react";
import { MessageSquareQuote, ShoppingBag, Sparkles } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";
import { buildProductJsonLd } from "@/lib/seo";
import { trackMarketingEvent } from "@/lib/tracking";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { ProductReviews } from "@/components/storefront/ProductReviews";

type AbsaResponse = components["schemas"]["AbsaPredictResponse"];

/**
 * Local shape of the catalog product-detail payload. The generated
 * `@koma/contracts` on this branch does not yet expose the catalog detail
 * endpoint, so the component reads it through the same-origin BFF and
 * degrades gracefully when the backend has not shipped it.
 */
interface VariantView {
  id: string;
  size: string;
  color: string;
  sku: string;
  sale_price_vnd: number;
  available: number;
}

interface ProductView {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  category_name?: string | null;
  image_key?: string | null;
  variants: VariantView[];
}

export interface ProductDetailProps {
  slug: string;
}

const ASPECT_LABELS: Record<string, string> = {
  chat_lieu: "Chất liệu",
  kieu_dang: "Kiểu dáng",
  kich_co: "Kích cỡ",
  gia_ca: "Giá cả",
  dich_vu: "Dịch vụ",
};

const SENTIMENT_LABELS: Record<string, { label: string; className: string }> = {
  POS: { label: "Tích cực", className: "text-emerald-700" },
  NEG: { label: "Cần cải thiện", className: "text-red-700" },
  NEU: { label: "Trung tính", className: "text-neutral-600" },
  NONE: { label: "Chưa rõ", className: "text-neutral-400" },
};

export function ProductDetail({ slug }: ProductDetailProps) {
  const [product, setProduct] = useState<ProductView | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [absa, setAbsa] = useState<AbsaResponse | null>(null);
  const [absaLoading, setAbsaLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    // setState calls happen only in async callbacks (never synchronously in the effect body).
    Promise.resolve()
      .then(() =>
        fetch(`/api/backend/api/v1/catalog/products/${encodeURIComponent(slug)}`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        }),
      )
      .then(async (res) => {
        if (!res.ok) throw new Error(`catalog ${res.status}`);
        return (await res.json()) as ProductView;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setProduct(data);
        setSelectedVariantId(data.variants?.[0]?.id ?? null);
        setLoading(false);
        void trackMarketingEvent({
          event_type: "product_view",
          variant_id: data.variants?.[0]?.id,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setUnavailable(true);
        setLoading(false);
      });

    return () => controller.abort();
  }, [slug]);

  async function handleSummarizeReviews() {
    if (!product || absaLoading) return;
    setAbsaLoading(true);
    try {
      const { data } = await browserApi.POST("/api/v1/ai/absa/predict", {
        body: {
          text: product.name,
          persist: false,
          product_id: product.id,
        },
      });
      if (data) setAbsa(data);
    } catch {
      // Enhancement only: silently degrade when the model is unavailable.
    } finally {
      setAbsaLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="grid gap-8 md:grid-cols-2" aria-busy="true">
        <div className="aspect-[3/4] animate-pulse rounded-xl bg-neutral-100" />
        <div className="space-y-3">
          <div className="h-6 w-2/3 animate-pulse rounded bg-neutral-100" />
          <div className="h-5 w-1/3 animate-pulse rounded bg-neutral-100" />
          <div className="h-24 w-full animate-pulse rounded bg-neutral-100" />
        </div>
      </div>
    );
  }

  if (unavailable || !product) {
    return (
      <div className="space-y-8">
        <div className="rounded-lg border border-neutral-200 bg-white p-6">
          <h1 className="text-lg font-semibold">Không tìm thấy sản phẩm</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Sản phẩm có thể đã ngừng kinh doanh hoặc đường dẫn không đúng. Khám phá thêm ở phần gợi
            ý bên dưới.
          </p>
        </div>
        <RecommendationsCarousel surface="S2" title="Có thể bạn sẽ thích" />
      </div>
    );
  }

  const selectedVariant = product.variants.find((v) => v.id === selectedVariantId);
  const priceVnd = selectedVariant?.sale_price_vnd ?? product.variants[0]?.sale_price_vnd ?? 0;
  const available = selectedVariant?.available ?? 0;
  const productJsonLd = buildProductJsonLd({
    name: product.name,
    slug: product.slug,
    description: product.description ?? product.name,
    priceVnd,
    imageUrl: "",
    sku: selectedVariant?.sku ?? product.variants[0]?.sku ?? product.slug,
    inStock: product.variants.some((v) => v.available > 0),
  });

  return (
    <div className="space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
      />
      <div className="grid gap-8 md:grid-cols-2">
        <KomaImage
          src={product.image_key ?? ""}
          alt={product.name}
          priority
          sizes="(max-width: 768px) 100vw, 50vw"
          containerClassName="rounded-xl"
        />

        <div className="space-y-4">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-neutral-500 uppercase">
            {product.category_name ?? "KOMA STUDIO"}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{product.name}</h1>
          <p className="text-xl font-semibold tabular-nums">{formatVnd(priceVnd)}</p>
          {product.description ? (
            <p className="text-sm leading-relaxed text-neutral-600">{product.description}</p>
          ) : null}

          <div>
            <p className="mb-2 text-xs font-medium text-neutral-500">Phân loại</p>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((variant) => {
                const isActive = variant.id === selectedVariantId;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setSelectedVariantId(variant.id)}
                    aria-pressed={isActive}
                    className={`min-h-[40px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                      isActive
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-100"
                    } ${variant.available <= 0 ? "opacity-50" : ""}`}
                  >
                    {[variant.size, variant.color].filter(Boolean).join(" · ") || variant.sku}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-neutral-500">
              {available > 0 ? `Còn ${available} sản phẩm` : "Tạm hết hàng"}
            </p>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={!selectedVariant || available <= 0}
              onClick={() =>
                void trackMarketingEvent({
                  event_type: "add_to_cart",
                  variant_id: selectedVariant?.id,
                })
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-40"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Thêm vào giỏ
            </button>
            <button
              type="button"
              onClick={() => void handleSummarizeReviews()}
              disabled={absaLoading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-neutral-300 px-5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              {absaLoading ? "Đang tóm tắt…" : "Tóm tắt đánh giá bằng AI"}
            </button>
          </div>

          {absa ? (
            <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900">
                <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
                Tóm tắt khía cạnh từ đánh giá khách hàng
              </p>
              <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
                {absa.aspects.map((aspect) => {
                  const tone = SENTIMENT_LABELS[aspect.sentiment] ?? SENTIMENT_LABELS.NONE;
                  return (
                    <li key={`${aspect.aspect}-${aspect.class_id}`} className="flex items-center justify-between gap-2">
                      <span className="text-indigo-900/80">
                        {ASPECT_LABELS[aspect.aspect] ?? aspect.aspect}
                      </span>
                      <span className={`font-semibold ${tone.className}`}>{tone.label}</span>
                    </li>
                  );
                })}
              </ul>
              {absa.inference_mode === "fallback_rule" ? (
                <p className="mt-2 text-[11px] text-indigo-700/70">
                  Kết quả dự phòng theo quy tắc (mô hình đang tạm nghỉ).
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <ProductReviews productId={product.id} />

      <RecommendationsCarousel
        surface="S2"
        title="Sản phẩm tương tự"
        anchorProductId={product.id}
      />
    </div>
  );
}
