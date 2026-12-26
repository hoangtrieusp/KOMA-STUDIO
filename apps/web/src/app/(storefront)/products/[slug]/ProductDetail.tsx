"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Minus,
  Plus,
  RefreshCw,
  Ruler,
  ShoppingBag,
  Star,
  Store,
  Truck,
} from "lucide-react";
import { KomaImage } from "@/components/KomaImage";
import { addToCart } from "@/lib/cart";
import { formatVnd } from "@/lib/format";
import { trackMarketingEvent } from "@/lib/tracking";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { ProductReviews } from "@/components/storefront/ProductReviews";
import { SizeGuideModal } from "@/components/storefront/SizeGuideModal";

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

interface BranchVariantStock {
  variant_id: string;
  sku: string;
  color: string;
  size: string;
  available_qty: number;
  stock_status: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
}

interface BranchAvailability {
  warehouse_id: string;
  code: string;
  name: string;
  city?: string | null;
  address?: string | null;
  phone?: string | null;
  opening_hours?: string | null;
  supports_bopis: boolean;
  total_available: number;
  stock_status: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
  variants: BranchVariantStock[];
}

export interface ProductDetailProps {
  slug: string;
  initialProduct?: ProductView | null;
}

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "FREE"];

function sortSizes(sizes: string[]): string[] {
  return [...sizes].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a.toUpperCase());
    const ib = SIZE_ORDER.indexOf(b.toUpperCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b, "vi");
  });
}

function getColorSwatchHex(colorName: string): { hex: string; isLight: boolean } {
  const norm = colorName.trim().toLowerCase();
  if (norm.includes("đen") || norm === "black") return { hex: "#171717", isLight: false };
  if (norm.includes("trắng") || norm === "white") return { hex: "#ffffff", isLight: true };
  if (norm.includes("kem") || norm.includes("cream") || norm.includes("ngà")) {
    return { hex: "#f5efe6", isLight: true };
  }
  if (norm.includes("be") || norm.includes("beige") || norm.includes("cát")) {
    return { hex: "#d6c5ae", isLight: true };
  }
  if (norm.includes("xám đậm") || norm.includes("ghi đậm") || norm.includes("than")) {
    return { hex: "#4b5563", isLight: false };
  }
  if (norm.includes("xám nhạt") || norm.includes("bạc")) return { hex: "#d1d5db", isLight: true };
  if (norm.includes("xám") || norm.includes("ghi") || norm.includes("grey") || norm.includes("gray")) {
    return { hex: "#737373", isLight: false };
  }
  if (norm.includes("navy") || norm.includes("xanh đen") || norm.includes("xanh đậm")) {
    return { hex: "#1e3a5f", isLight: false };
  }
  if (norm.includes("xanh rêu") || norm.includes("olive") || norm.includes("rêu")) {
    return { hex: "#4d5d42", isLight: false };
  }
  if (norm.includes("xanh lá") || norm.includes("xanh lục") || norm.includes("green")) {
    return { hex: "#2f6f4e", isLight: false };
  }
  if (norm.includes("xanh nhạt") || norm.includes("xanh pastel")) {
    return { hex: "#93c5fd", isLight: true };
  }
  if (norm.includes("xanh") || norm.includes("blue") || norm.includes("denim")) {
    return { hex: "#2563eb", isLight: false };
  }
  if (norm.includes("nâu") || norm.includes("brown") || norm.includes("camel")) {
    return { hex: "#7c5338", isLight: false };
  }
  if (norm.includes("đỏ đô") || norm.includes("rượu") || norm.includes("burgundy")) {
    return { hex: "#7f1d1d", isLight: false };
  }
  if (norm.includes("đỏ") || norm.includes("red")) return { hex: "#b91c1c", isLight: false };
  if (norm.includes("hồng") || norm.includes("pink")) return { hex: "#e5a3b4", isLight: true };
  if (norm.includes("vàng") || norm.includes("yellow")) return { hex: "#eab308", isLight: true };
  if (norm.includes("cam") || norm.includes("orange")) return { hex: "#ea580c", isLight: false };
  if (norm.includes("tím") || norm.includes("purple")) return { hex: "#6d28d9", isLight: false };
  return { hex: "#a3a3a3", isLight: false };
}

/**
 * KOMA SKU convention: `KOMA-<productCode>-<imageSlot>-<size>` (e.g. `KOMA-0300-2-FREE`).
 * Image keys follow `products/<slug>/<imageSlot>-<hash>`.
 */
function extractSkuImageSlot(sku: string): string | null {
  const parts = sku.split("-");
  if (parts.length >= 4 && /^\d+$/.test(parts[2])) {
    return parts[2];
  }
  return null;
}

function extractImageKeySlot(imageKey: string): string | null {
  const filename = imageKey.split("/").pop() ?? "";
  const match = /^(\d+)-/.exec(filename);
  return match ? match[1] : null;
}

function findImageKeyForVariant(
  images: ProductImageView[] | undefined,
  variant: VariantView | null,
): string | null {
  if (!images || images.length === 0 || !variant) return null;
  const slot = extractSkuImageSlot(variant.sku);
  if (!slot) return null;
  const matched = images.find((img) => extractImageKeySlot(img.image_key) === slot);
  return matched?.image_key ?? null;
}

function resolveInitialSelection(data: ProductView | null): {
  defaultVariant: VariantView | null;
  syncedImage: string;
} {
  if (!data) return { defaultVariant: null, syncedImage: "" };
  const primaryImgObj = data.images?.find((img) => img.is_primary) ?? data.images?.[0];
  const primaryImgKey = primaryImgObj?.image_key ?? data.image_key ?? "";
  const primarySlot = primaryImgKey ? extractImageKeySlot(primaryImgKey) : null;

  const defaultVariant =
    (primarySlot
      ? data.variants.find(
          (v) => extractSkuImageSlot(v.sku) === primarySlot && v.available > 0,
        ) ?? data.variants.find((v) => extractSkuImageSlot(v.sku) === primarySlot)
      : undefined) ??
    data.variants.find((v) => v.available > 0) ??
    data.variants[0] ??
    null;

  const syncedImage = findImageKeyForVariant(data.images, defaultVariant) ?? primaryImgKey;
  return { defaultVariant, syncedImage };
}

export function ProductDetail({ slug, initialProduct = null }: ProductDetailProps) {
  const router = useRouter();
  const initialSelection = useMemo(
    () => resolveInitialSelection(initialProduct),
    [initialProduct],
  );
  const [product, setProduct] = useState<ProductView | null>(initialProduct);
  const [loading, setLoading] = useState(!initialProduct);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    initialSelection.defaultVariant?.id ?? null,
  );
  const [activeImageKey, setActiveImageKey] = useState<string>(initialSelection.syncedImage);
  const [qty, setQty] = useState(1);
  const [addedBanner, setAddedBanner] = useState<string | null>(null);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [branches, setBranches] = useState<BranchAvailability[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [reviewSummary, setReviewSummary] = useState<{
    total: number;
    averageRating: number | null;
  }>({ total: 0, averageRating: null });

  const handleReviewSummary = useCallback(
    (summary: { total: number; averageRating: number | null }) => {
      setReviewSummary(summary);
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/backend/api/v1/catalog/products/${encodeURIComponent(slug)}/store-availability`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { branches?: BranchAvailability[] } | null) => {
        if (!controller.signal.aborted && payload && Array.isArray(payload.branches)) {
          setBranches(payload.branches);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setBranchesLoading(false);
      });
    return () => controller.abort();
  }, [slug, reloadSeq]);

  useEffect(() => {
    if (initialProduct && initialProduct.slug === slug && reloadSeq === 0) {
      const { defaultVariant } = resolveInitialSelection(initialProduct);
      void trackMarketingEvent({
        event_type: "product_view",
        variant_id: defaultVariant?.id,
        value_vnd: defaultVariant?.sale_price_vnd,
        items: defaultVariant
          ? [
              {
                item_id: defaultVariant.sku || defaultVariant.id,
                item_name: initialProduct.name,
                item_variant:
                  [defaultVariant.color, defaultVariant.size].filter(Boolean).join(" / ") ||
                  undefined,
                item_category: initialProduct.category_name ?? undefined,
                price: defaultVariant.sale_price_vnd,
                quantity: 1,
              },
            ]
          : undefined,
      });
      return;
    }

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

        const primaryImgObj = data.images?.find((img) => img.is_primary) ?? data.images?.[0];
        const primaryImgKey = primaryImgObj?.image_key ?? data.image_key ?? "";
        const primarySlot = primaryImgKey ? extractImageKeySlot(primaryImgKey) : null;

        // Align initial selected variant with the primary hero photo so color & image always match.
        const defaultVariant =
          (primarySlot
            ? data.variants.find(
                (v) => extractSkuImageSlot(v.sku) === primarySlot && v.available > 0,
              ) ?? data.variants.find((v) => extractSkuImageSlot(v.sku) === primarySlot)
            : undefined) ??
          data.variants.find((v) => v.available > 0) ??
          data.variants[0] ??
          null;

        const syncedImage =
          findImageKeyForVariant(data.images, defaultVariant) ?? primaryImgKey;

        setProduct(data);
        setUnavailable(false);
        setLoadError(null);
        setActiveImageKey(syncedImage);
        setSelectedVariantId(defaultVariant?.id ?? null);
        setQty(1);
        setAddedBanner(null);
        setReviewSummary({ total: 0, averageRating: null });
        setLoading(false);
        void trackMarketingEvent({
          event_type: "product_view",
          variant_id: defaultVariant?.id,
          value_vnd: defaultVariant?.sale_price_vnd,
          items: defaultVariant
            ? [
                {
                  item_id: defaultVariant.sku || defaultVariant.id,
                  item_name: data.name,
                  item_variant: [defaultVariant.color, defaultVariant.size].filter(Boolean).join(" / ") || undefined,
                  item_category: data.category_name ?? undefined,
                  price: defaultVariant.sale_price_vnd,
                  quantity: 1,
                },
              ]
            : undefined,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setLoadError("Không thể tải thông tin sản phẩm lúc này. Vui lòng thử lại.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [slug, reloadSeq, initialProduct]);

  const colors = useMemo(() => {
    if (!product) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const v of product.variants) {
      const c = v.color?.trim();
      if (c && !seen.has(c)) {
        seen.add(c);
        result.push(c);
      }
    }
    return result;
  }, [product]);

  const sizes = useMemo(() => {
    if (!product) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const v of product.variants) {
      const s = v.size?.trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        result.push(s);
      }
    }
    return sortSizes(result);
  }, [product]);

  if (loading) {
    return (
      <div className="grid gap-8 md:grid-cols-2" aria-busy="true">
        <div className="aspect-[3/4] animate-pulse rounded-xl bg-neutral-100" />
        <div className="space-y-3">
          <div className="h-4 w-1/3 animate-pulse rounded bg-neutral-100" />
          <div className="h-7 w-3/4 animate-pulse rounded bg-neutral-100" />
          <div className="h-6 w-1/4 animate-pulse rounded bg-neutral-100" />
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

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0] ?? null;
  const selectedColor = selectedVariant?.color?.trim() ?? "";
  const selectedSize = selectedVariant?.size?.trim() ?? "";

  const priceVnd = selectedVariant?.sale_price_vnd ?? 0;
  const listPriceVnd = selectedVariant?.list_price_vnd ?? 0;
  const discountPct =
    listPriceVnd > priceVnd && listPriceVnd > 0
      ? Math.round(((listPriceVnd - priceVnd) / listPriceVnd) * 100)
      : 0;
  const available = selectedVariant?.available ?? 0;
  const maxQty = Math.max(1, Math.min(20, available));
  const variantLabel = selectedVariant
    ? [selectedVariant.color, selectedVariant.size].filter(Boolean).join(" · ") ||
      selectedVariant.sku
    : "";

  function selectColor(color: string) {
    if (!product) return;
    const target =
      product.variants.find(
        (v) => v.color.trim() === color && v.size.trim() === selectedSize && v.available > 0,
      ) ??
      product.variants.find((v) => v.color.trim() === color && v.available > 0) ??
      product.variants.find((v) => v.color.trim() === color);
    if (!target) return;
    setSelectedVariantId(target.id);
    setQty(1);
    setAddedBanner(null);
    const matchedImg = findImageKeyForVariant(product.images, target);
    if (matchedImg) {
      setActiveImageKey(matchedImg);
    }
  }

  function selectSize(size: string) {
    if (!product) return;
    const target =
      product.variants.find(
        (v) => v.size.trim() === size && v.color.trim() === selectedColor,
      ) ??
      product.variants.find((v) => v.size.trim() === size && v.available > 0) ??
      product.variants.find((v) => v.size.trim() === size);
    if (!target) return;
    setSelectedVariantId(target.id);
    setQty(1);
    setAddedBanner(null);
    const matchedImg = findImageKeyForVariant(product.images, target);
    if (matchedImg) {
      setActiveImageKey(matchedImg);
    }
  }

  function handleThumbnailClick(imageKey: string) {
    setActiveImageKey(imageKey);
    if (!product) return;
    const slot = extractImageKeySlot(imageKey);
    if (!slot) return;
    const matchingVariant =
      product.variants.find(
        (v) =>
          extractSkuImageSlot(v.sku) === slot &&
          v.size.trim() === selectedSize &&
          v.available > 0,
      ) ??
      product.variants.find((v) => extractSkuImageSlot(v.sku) === slot && v.available > 0) ??
      product.variants.find((v) => extractSkuImageSlot(v.sku) === slot);
    if (matchingVariant) {
      setSelectedVariantId(matchingVariant.id);
      setQty(1);
      setAddedBanner(null);
    }
  }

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
        image_src: primaryImageKey || galleryKeys[0] || undefined,
      },
      clampedQty,
    );
    void trackMarketingEvent({
      event_type: "add_to_cart",
      variant_id: selectedVariant.id,
      value_vnd: selectedVariant.sale_price_vnd * clampedQty,
      items: [
        {
          item_id: selectedVariant.sku || selectedVariant.id,
          item_name: product.name,
          item_variant: variantLabel,
          item_category: product.category_name ?? undefined,
          price: selectedVariant.sale_price_vnd,
          quantity: clampedQty,
        },
      ],
    });
    if (redirectToCheckout) {
      router.push("/checkout");
      return;
    }
    setAddedBanner(`Đã thêm ${clampedQty} × ${product.name} (${variantLabel}) vào giỏ hàng.`);
  }

  return (
    <div className="space-y-10 pb-24 md:pb-0">
      <nav aria-label="Điều hướng trang" className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
        <Link href="/" className="hover:text-neutral-900">
          Trang chủ
        </Link>
        <ChevronRight className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
        <Link href="/products" className="hover:text-neutral-900">
          Bộ sưu tập
        </Link>
        {product.category_name ? (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
            <span className="text-neutral-600">{product.category_name}</span>
          </>
        ) : null}
        <ChevronRight className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
        <span className="truncate font-medium text-neutral-900">{product.name}</span>
      </nav>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          <KomaImage
            src={primaryImageKey}
            alt={selectedColor ? `${product.name} - màu ${selectedColor}` : product.name}
            lcp
            sizes="(max-width: 768px) 100vw, 50vw"
            containerClassName="rounded-xl border border-neutral-200"
          />
          {galleryKeys.length > 1 ? (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {galleryKeys.slice(0, 10).map((key, idx) => {
                const isSelected = key === primaryImageKey;
                return (
                  <button
                    key={`${key}-${idx}`}
                    type="button"
                    onClick={() => handleThumbnailClick(key)}
                    aria-label={`Xem ảnh ${idx + 1}`}
                    aria-pressed={isSelected}
                    className={`overflow-hidden rounded-lg border-2 transition ${
                      isSelected
                        ? "border-neutral-900"
                        : "border-transparent hover:border-neutral-300"
                    }`}
                  >
                    <KomaImage src={key} alt={`${product.name} - ảnh ${idx + 1}`} sizes="120px" />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="space-y-5">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.18em] text-neutral-500 uppercase">
              {product.category_name ?? "KOMA STUDIO"}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">
              {product.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
              {selectedVariant?.sku ? (
                <span className="font-mono text-[11px] text-neutral-500">
                  Mã SP: {selectedVariant.sku}
                </span>
              ) : null}
              {reviewSummary.total > 0 && reviewSummary.averageRating !== null ? (
                <a
                  href="#reviews"
                  className="inline-flex items-center gap-1 font-medium text-neutral-800 hover:underline"
                >
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                  <span className="tabular-nums">{reviewSummary.averageRating.toFixed(1)}</span>
                  <span className="text-neutral-500">({reviewSummary.total} đánh giá)</span>
                </a>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-baseline gap-2.5">
            <p className="text-2xl font-semibold text-neutral-950 tabular-nums">
              {formatVnd(priceVnd)}
            </p>
            {listPriceVnd > priceVnd ? (
              <>
                <p className="text-sm text-neutral-400 line-through tabular-nums">
                  {formatVnd(listPriceVnd)}
                </p>
                {discountPct > 0 ? (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700 tabular-nums">
                    -{discountPct}%
                  </span>
                ) : null}
              </>
            ) : null}
          </div>

          {product.description ? (
            <p className="text-sm leading-relaxed text-neutral-600">{product.description}</p>
          ) : null}

          {colors.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-600">
                  Màu sắc: <strong className="font-semibold text-neutral-900">{selectedColor}</strong>
                </span>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn màu sắc">
                {colors.map((color) => {
                  const isActive = color === selectedColor;
                  const hasStock = product.variants.some(
                    (v) => v.color.trim() === color && v.available > 0,
                  );
                  const swatch = getColorSwatchHex(color);
                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => selectColor(color)}
                      aria-label={`Chọn màu ${color}${!hasStock ? " (tạm hết hàng)" : ""}`}
                      aria-pressed={isActive}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
                        isActive
                          ? "border-neutral-900 bg-neutral-900 text-white"
                          : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-500"
                      } ${!hasStock ? "opacity-50" : ""}`}
                    >
                      <span
                        className={`h-4 w-4 shrink-0 rounded-full ${
                          swatch.isLight ? "border border-neutral-300" : "border border-black/15"
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                        aria-hidden="true"
                      />
                      <span>{color}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {sizes.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-neutral-600">
                  Kích cỡ: <strong className="font-semibold text-neutral-900">{selectedSize}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSizeGuideOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 underline underline-offset-2 hover:text-neutral-950"
                >
                  <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
                  Bảng quy đổi kích cỡ
                </button>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn kích cỡ">
                {sizes.map((size) => {
                  const matchingVariant = product.variants.find(
                    (v) => v.size.trim() === size && v.color.trim() === selectedColor,
                  );
                  const isActive = size === selectedSize;
                  const isAvailable = (matchingVariant?.available ?? 0) > 0;
                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={!matchingVariant}
                      onClick={() => selectSize(size)}
                      aria-label={`Chọn kích cỡ ${size}${!isAvailable ? " (tạm hết hàng)" : ""}`}
                      aria-pressed={isActive}
                      className={`min-h-[44px] min-w-[52px] rounded-lg border px-3.5 text-xs font-medium transition-colors ${
                        isActive
                          ? "border-neutral-900 bg-neutral-900 text-white"
                          : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-500"
                      } ${!isAvailable ? "line-through opacity-45" : ""}`}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-neutral-500">
                {available > 0 ? (
                  <span className="text-emerald-700">Còn hàng ({available})</span>
                ) : (
                  <span className="text-red-700">Tạm hết hàng</span>
                )}
              </p>
            </div>
          ) : null}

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
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-neutral-900 px-6 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-40"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Thêm vào giỏ
            </button>
            <button
              type="button"
              disabled={!selectedVariant || available <= 0}
              onClick={() => handleAddToCart(true)}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-lg border border-neutral-900 bg-white px-6 text-sm font-medium text-neutral-900 hover:bg-neutral-100 disabled:opacity-40"
            >
              Mua ngay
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

          <div className="grid gap-2.5 rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 text-xs text-neutral-700">
            <div className="flex items-start gap-2.5">
              <Truck className="mt-0.5 h-4 w-4 shrink-0 text-neutral-700" aria-hidden="true" />
              <span>Miễn phí giao hàng toàn quốc cho đơn từ 500.000 ₫ (giao nhanh 2–4 ngày).</span>
            </div>
            <div className="flex items-start gap-2.5">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-neutral-700" aria-hidden="true" />
              <span>
                <strong>Đổi cỡ &amp; hoàn trả miễn phí 14 ngày</strong> (còn nguyên tem mác) · Được{" "}
                <strong>đồng kiểm ngoại quan</strong> trước khi thanh toán COD.{" "}
                <Link
                  href="/terms#returns"
                  className="font-medium text-neutral-900 underline underline-offset-2 hover:text-neutral-700"
                >
                  Xem chính sách
                </Link>
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Store className="mt-0.5 h-4 w-4 shrink-0 text-neutral-700" aria-hidden="true" />
              <span>
                Hỗ trợ đặt trực tuyến và nhận tại{" "}
                <Link href="/stores" className="font-medium text-neutral-900 underline">
                  Chi nhánh Thủ Đức
                </Link>
                .
              </span>
            </div>
          </div>

          <section
            aria-label="Tồn kho tại hệ thống cửa hàng"
            className="rounded-xl border border-neutral-200 bg-white p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                <Store className="h-3.5 w-3.5 text-neutral-700" aria-hidden="true" />
                Tồn kho tại cửa hàng
                {selectedVariant ? (
                  <span className="font-normal text-neutral-500">
                    ({selectedVariant.color} / {selectedVariant.size})
                  </span>
                ) : null}
              </h2>
              <Link
                href="/stores"
                className="text-[11px] font-medium text-neutral-600 underline hover:text-neutral-950"
              >
                Xem bản đồ
              </Link>
            </div>
            {branchesLoading ? (
              <p className="mt-2.5 text-xs text-neutral-500">Đang kiểm tra tồn kho chi nhánh…</p>
            ) : branches.length === 0 ? (
              <p className="mt-2.5 text-xs text-neutral-500">
                Chưa có dữ liệu tồn kho theo chi nhánh.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-neutral-100 text-xs">
                {branches.map((branch) => {
                  const matchedVariant = selectedVariant
                    ? branch.variants.find((v) => v.variant_id === selectedVariant.id)
                    : undefined;
                  const qtyAtBranch = matchedVariant
                    ? matchedVariant.available_qty
                    : branch.total_available;
                  const statusAtBranch = matchedVariant
                    ? matchedVariant.stock_status
                    : branch.stock_status;
                  const badgeClass =
                    statusAtBranch === "IN_STOCK"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : statusAtBranch === "LOW_STOCK"
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-neutral-100 text-neutral-500 border-neutral-200";
                  const badgeText =
                    statusAtBranch === "IN_STOCK"
                      ? `Còn hàng (${qtyAtBranch})`
                      : statusAtBranch === "LOW_STOCK"
                        ? `Sắp hết (${qtyAtBranch})`
                        : "Hết hàng";

                  return (
                    <li
                      key={branch.code}
                      className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-neutral-900">{branch.name}</span>
                          {branch.supports_bopis ? (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                              Nhận tại CH
                            </span>
                          ) : null}
                        </div>
                        {branch.address ? (
                          <p className="mt-0.5 text-[11px] text-neutral-500">{branch.address}</p>
                        ) : null}
                        {branch.phone ? (
                          <a
                            href={`tel:${branch.phone.replace(/\s+/g, "")}`}
                            className="mt-0.5 inline-block text-[11px] font-medium text-neutral-700 underline underline-offset-2 hover:text-neutral-950"
                          >
                            Hotline: {branch.phone}
                          </a>
                        ) : null}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${badgeClass}`}
                      >
                        {badgeText}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <details className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-xs text-neutral-700">
            <summary className="cursor-pointer font-semibold text-neutral-900">
              Hướng dẫn bảo quản & thông tin thêm
            </summary>
            <ul className="mt-2.5 list-disc space-y-1 pl-4 leading-relaxed text-neutral-600">
              <li>Giặt máy chế độ nhẹ với nước lạnh dưới 30°C, không dùng chất tẩy mạnh.</li>
              <li>Phơi trong bóng râm để giữ màu và độ bền sợi vải tối ưu.</li>
              <li>Ủi hơi nước ở nhiệt độ thấp; không vắt xoắn mạnh với vải dệt kim/len.</li>
            </ul>
          </details>
        </div>
      </div>

      <ProductReviews
        productId={product.id}
        productName={product.name}
        productSlug={product.slug}
        onSummaryChange={handleReviewSummary}
      />

      <RecommendationsCarousel
        surface="S2"
        title="Sản phẩm tương tự"
        anchorProductId={product.id}
      />

      <SizeGuideModal
        open={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
        categoryName={product.category_name}
        availableSizes={sizes}
        onSelectSize={(size) => {
          selectSize(size);
          setSizeGuideOpen(false);
        }}
      />

      {/* Mobile Sticky Add-to-Cart bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] text-neutral-500">
              {variantLabel || product.name}
            </p>
            <p className="text-base font-semibold text-neutral-950 tabular-nums">
              {formatVnd(priceVnd)}
            </p>
          </div>
          <button
            type="button"
            disabled={!selectedVariant || available <= 0}
            onClick={() => handleAddToCart(false)}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-40"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            {available > 0 ? "Thêm vào giỏ" : "Hết hàng"}
          </button>
        </div>
      </div>
    </div>
  );
}
