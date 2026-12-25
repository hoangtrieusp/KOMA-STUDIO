"use client";

import { safeJsonLd } from "@/lib/json-ld";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, MessageSquareQuote, Minus, Plus, ShoppingBag, Sparkles } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { KomaImage } from "@/components/KomaImage";
import { addToCart } from "@/lib/cart";
import { formatVnd } from "@/lib/format";
import komaImageLoader from "@/lib/image-loader";
import { buildProductJsonLd } from "@/lib/seo";
import { trackMarketingEvent } from "@/lib/tracking";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { ProductReviews } from "@/components/storefront/ProductReviews";

type AbsaResponse = components["schemas"]["AbsaPredictResponse"];

interface ProductImageView {
  image_key: string;
  is_primary: boolean;
}

interface VariantView {
  id: string;
  size: string;
  color: string;
  sku: string;
  list_price_vnd?: number;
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
  images?: ProductImageView[];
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
  const router = useRouter();
  const [product, setProduct] = useState<ProductView | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [activeImageKey, setActiveImageKey] = useState<string>("");
  const [qty, setQty] = useState(1);
  const [addedBanner, setAddedBanner] = useState<string | null>(null);
  const [absa, setAbsa] = useState<AbsaResponse | null>(null);
  const [absaLoading, setAbsaLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    Promise.resolve()
      .then(() =>
        fetch(`/api/backend/api/v1/catalog/products/${encodeURIComponent(slug)}`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        }),
      )
      .then(async (res) => {
        if (res.status === 404) {
          return null;
        }
        if (!res.ok) throw new Error(`catalog ${res.status}`);
        return (await res.json()) as ProductView;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data === null) {
          setProduct(null);
          setUnavailable(true);
          setLoadError(null);
          setLoading(false);
          return;
        }
        const primaryImg =
          data.images?.find((img) => img.is_primary)?.image_key ??
          data.images?.[0]?.image_key ??
          data.image_key ??
          "";
        const defaultVariant =
          data.variants?.find((v) => v.available > 0) ?? data.variants?.[0] ?? null;
        setProduct(data);
        setUnavailable(false);
        setLoadError(null);
        setActiveImageKey(primaryImg);
        setSelectedVariantId(defaultVariant?.id ?? null);
        setQty(1);
        setAddedBanner(null);
        setLoading(false);
        void trackMarketingEvent({
          event_type: "product_view",
          variant_id: defaultVariant?.id,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setLoadError("Không thể tải thông tin sản phẩm lúc này. Vui lòng thử lại.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [slug, reloadSeq]);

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

  if (loadError) {
    return (
      <div className="space-y-8">
        <div className="rounded-lg border border-red-200 bg-red-50 p-6">
          <h1 className="text-lg font-semibold text-red-900">Không thể tải sản phẩm</h1>
          <p className="mt-1 text-sm text-red-800">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              setReloadSeq((n) => n + 1);
            }}
            className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Thử lại
          </button>
        </div>
        <RecommendationsCarousel surface="S4" title="Có thể bạn sẽ thích" />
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
        <RecommendationsCarousel surface="S4" title="Có thể bạn sẽ thích" />
      </div>
    );
  }

  const galleryKeys =
    product.images && product.images.length > 0
      ? product.images.map((i) => i.image_key)
      : product.image_key
        ? [product.image_key]
        : [];
  const primaryImageKey = activeImageKey || galleryKeys[0] || "";

  const selectedVariant = product.variants.find((v) => v.id === selectedVariantId);
  const priceVnd = selectedVariant?.sale_price_vnd ?? product.variants[0]?.sale_price_vnd ?? 0;
  const listPriceVnd = selectedVariant?.list_price_vnd ?? 0;
  const available = selectedVariant?.available ?? 0;
  const maxQty = Math.max(1, Math.min(20, available));
  const variantLabel = selectedVariant
    ? [selectedVariant.size, selectedVariant.color].filter(Boolean).join(" · ") ||
      selectedVariant.sku
    : "";

  const resolvedJsonLdImage = primaryImageKey
    ? komaImageLoader({ src: primaryImageKey, width: 768 })
    : "";

  const productJsonLd = buildProductJsonLd({
    name: product.name,
    slug: product.slug,
    description: product.description ?? product.name,
    priceVnd,
    imageUrl: resolvedJsonLdImage,
    sku: selectedVariant?.sku ?? product.variants[0]?.sku ?? product.slug,
    inStock: product.variants.some((v) => v.available > 0),
  });

  function handleAddToCart(redirectToCheckout = false) {
    if (!product || !selectedVariant || available <= 0) return;
    const clampedQty = Math.max(1, Math.min(qty, maxQty));
    addToCart(
      {
        variant_id: selectedVariant.id,
        product_id: product.id,
        slug: product.slug,
        name: product.name,
        variant_label: variantLabel,
        price_vnd: selectedVariant.sale_price_vnd,
        image_src: galleryKeys[0] || primaryImageKey || undefined,
      },
      clampedQty,
    );
    void trackMarketingEvent({
      event_type: "add_to_cart",
      variant_id: selectedVariant.id,
    });
    if (redirectToCheckout) {
      router.push("/checkout");
      return;
    }
    setAddedBanner(`Đã thêm ${clampedQty} × ${product.name} (${variantLabel}) vào giỏ hàng.`);
  }

  return (
    <div className="space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(productJsonLd) }}
      />
      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          <KomaImage
            src={primaryImageKey}
            alt={product.name}
            priority
            sizes="(max-width: 768px) 100vw, 50vw"
            containerClassName="rounded-xl border border-neutral-200"
          />
          {galleryKeys.length > 1 ? (
            <div className="grid grid-cols-4 gap-2">
              {galleryKeys.slice(0, 8).map((key, idx) => {
                const isSelected = key === primaryImageKey;
                return (
                  <button
                    key={`${key}-${idx}`}
                    type="button"
                    onClick={() => setActiveImageKey(key)}
                    aria-label={`Xem ảnh ${idx + 1}`}
                    aria-pressed={isSelected}
                    className={`overflow-hidden rounded-lg border-2 transition ${
                      isSelected ? "border-neutral-900" : "border-transparent hover:border-neutral-300"
                    }`}
                  >
                    <KomaImage src={key} alt={`${product.name} - ảnh ${idx + 1}`} sizes="120px" />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-neutral-500 uppercase">
            {product.category_name ?? "KOMA STUDIO"}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{product.name}</h1>
          <div className="flex items-baseline gap-3">
            <p className="text-xl font-semibold tabular-nums">{formatVnd(priceVnd)}</p>
            {listPriceVnd > priceVnd ? (
              <p className="text-sm text-neutral-400 line-through tabular-nums">
                {formatVnd(listPriceVnd)}
              </p>
            ) : null}
          </div>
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
                    onClick={() => {
                      setSelectedVariantId(variant.id);
                      setQty(1);
                      setAddedBanner(null);
                    }}
                    aria-pressed={isActive}
                    className={`min-h-[44px] rounded-lg border px-3.5 text-xs font-medium transition-colors ${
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
              {available > 0 ? `Còn ${available} sản phẩm sẵn sàng giao` : "Tạm hết hàng"}
            </p>
          </div>

          {available > 0 ? (
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-neutral-600">Số lượng</span>
              <div className="inline-flex items-center rounded-lg border border-neutral-300 bg-white">
                <button
                  type="button"
                  aria-label="Giảm số lượng"
                  disabled={qty <= 1}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="flex h-11 w-11 items-center justify-center hover:bg-neutral-100 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <span className="w-10 text-center text-sm font-medium tabular-nums">{qty}</span>
                <button
                  type="button"
                  aria-label="Tăng số lượng"
                  disabled={qty >= maxQty}
                  onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                  className="flex h-11 w-11 items-center justify-center hover:bg-neutral-100 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              disabled={!selectedVariant || available <= 0}
              onClick={() => handleAddToCart(false)}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-40 sm:flex-none"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Thêm vào giỏ
            </button>
            <button
              type="button"
              disabled={!selectedVariant || available <= 0}
              onClick={() => handleAddToCart(true)}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-lg border border-neutral-900 bg-white px-5 text-sm font-medium text-neutral-900 hover:bg-neutral-100 disabled:opacity-40 sm:flex-none"
            >
              Mua ngay
            </button>
            <button
              type="button"
              onClick={() => void handleSummarizeReviews()}
              disabled={absaLoading}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:bg-neutral-100 disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              {absaLoading ? "Đang tóm tắt…" : "Tóm tắt đánh giá AI"}
            </button>
          </div>

          {addedBanner ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                {addedBanner}
              </span>
              <Link href="/cart" className="font-semibold underline hover:text-emerald-700">
                Xem giỏ hàng →
              </Link>
            </div>
          ) : null}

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
                    <li
                      key={`${aspect.aspect}-${aspect.class_id}`}
                      className="flex items-center justify-between gap-2"
                    >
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
