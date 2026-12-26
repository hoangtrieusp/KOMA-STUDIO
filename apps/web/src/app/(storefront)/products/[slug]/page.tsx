import { safeJsonLd } from "@/lib/json-ld";
import komaImageLoader from "@/lib/image-loader";
import {
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
  SITE_URL,
  type ProductReviewSeoInput,
} from "@/lib/seo";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ProductDetail } from "./ProductDetail";

interface PageProps {
  params: Promise<{ slug: string }>;
}

interface ProductImageSeo {
  image_key?: string;
  is_primary?: boolean;
}

interface ProductVariantSeo {
  sku?: string;
  color?: string | null;
  size?: string | null;
  sale_price_vnd?: number;
  list_price_vnd?: number;
  available?: number;
}

interface ProductSeoInfo {
  id: string;
  slug: string;
  spu_code?: string | null;
  name: string;
  description: string | null;
  category_name?: string | null;
  images: ProductImageSeo[];
  variants: ProductVariantSeo[];
}

interface ReviewApiItem {
  rating?: number;
  comment?: string;
  author_masked?: string;
  created_at?: string;
}

interface ProductReviewsSeo {
  total: number;
  averageRating: number | null;
  reviews: ProductReviewSeoInput[];
}

import { SERVER_API_BASE } from "@/lib/server-api-config";

const API_BASE = SERVER_API_BASE;

type ProductSeoFetchResult =
  | { status: "found"; info: ProductSeoInfo }
  | { status: "not_found" }
  | { status: "error" };

async function fetchProductSeoInfo(slug: string): Promise<ProductSeoFetchResult> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/catalog/products/${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return { status: "not_found" };
    if (!res.ok) return { status: "error" };
    const data = (await res.json()) as Partial<ProductSeoInfo>;
    if (!data?.id || !data?.name) return { status: "not_found" };
    return {
      status: "found",
      info: {
        id: data.id,
        slug: data.slug || slug,
        spu_code: data.spu_code ?? null,
        name: data.name,
        description: data.description ?? null,
        category_name: data.category_name ?? null,
        images: Array.isArray(data.images) ? data.images : [],
        variants: Array.isArray(data.variants) ? data.variants : [],
      },
    };
  } catch {
    return { status: "error" };
  }
}

async function fetchProductReviewsSeo(productId: string): Promise<ProductReviewsSeo> {
  try {
    const res = await fetch(
      `${API_BASE}/api/v1/reviews-cms/products/${encodeURIComponent(productId)}/reviews?page=1&page_size=5`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!res.ok) return { total: 0, averageRating: null, reviews: [] };
    const data = (await res.json()) as { items?: ReviewApiItem[]; total?: number };
    const items = Array.isArray(data.items) ? data.items : [];
    const valid = items.filter(
      (r) => typeof r.rating === "number" && r.rating >= 1 && r.rating <= 5,
    );
    const total = typeof data.total === "number" ? data.total : valid.length;
    const avg =
      valid.length > 0
        ? valid.reduce((acc, r) => acc + (r.rating ?? 0), 0) / valid.length
        : null;
    const reviews: ProductReviewSeoInput[] = valid
      .filter((r) => typeof r.comment === "string" && r.comment.trim().length > 0)
      .slice(0, 5)
      .map((r) => ({
        author: r.author_masked?.trim() || "Khách hàng KOMA STUDIO",
        rating: r.rating ?? 5,
        comment: r.comment!.trim(),
        createdAt: r.created_at ?? null,
      }));
    return { total, averageRating: avg, reviews };
  } catch {
    return { total: 0, averageRating: null, reviews: [] };
  }
}

function resolveProductImageUrls(images: ProductImageSeo[]): string[] {
  const ordered = [...images].sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)));
  const urls: string[] = [];
  for (const img of ordered) {
    const key = img.image_key?.trim();
    if (!key) continue;
    const resolved = komaImageLoader({ src: key, width: 1200 });
    if (resolved && !resolved.startsWith("/images/placeholder")) {
      urls.push(
        resolved.startsWith("http://") || resolved.startsWith("https://")
          ? resolved
          : `${SITE_URL}${resolved.startsWith("/") ? resolved : `/${resolved}`}`,
      );
    }
  }
  return urls;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await fetchProductSeoInfo(slug);
  if (result.status === "not_found") {
    return {
      title: "Không tìm thấy sản phẩm",
      description: "Sản phẩm không tồn tại hoặc đã ngừng kinh doanh tại KOMA STUDIO.",
      robots: { index: false, follow: false },
    };
  }
  const info = result.status === "found" ? result.info : null;
  const displayName = info?.name || slug.replace(/-/g, " ");
  const description =
    info?.description?.trim() ||
    `Chi tiết sản phẩm ${displayName} tại KOMA STUDIO — thời trang đa kênh chính hãng, đổi trả 7 ngày.`;
  const imageUrls = info ? resolveProductImageUrls(info.images) : [];
  const ogImages =
    imageUrls.length > 0
      ? [{ url: imageUrls[0], width: 1200, height: 1200, alt: displayName }]
      : undefined;

  return {
    title: displayName,
    description,
    alternates: { canonical: `/products/${slug}` },
    openGraph: {
      title: `${displayName} | KOMA STUDIO`,
      description,
      url: `/products/${slug}`,
      type: "website",
      locale: "vi_VN",
      siteName: "KOMA STUDIO",
      ...(ogImages ? { images: ogImages } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: `${displayName} | KOMA STUDIO`,
      description,
      ...(imageUrls.length > 0 ? { images: [imageUrls[0]] } : {}),
    },
  };
}

/** Reads `params` at request time, so it must live inside <Suspense> (cacheComponents). */
async function ProductRoute({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const result = await fetchProductSeoInfo(slug);
  if (result.status === "not_found") {
    notFound();
  }
  const info = result.status === "found" ? result.info : null;
  const reviewsSeo = info ? await fetchProductReviewsSeo(info.id) : null;

  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Bộ sưu tập", path: "/products" },
    { name: info?.name || slug, path: `/products/${slug}` },
  ]);

  let productJsonLd: Record<string, unknown> | null = null;
  if (info) {
    const prices = info.variants
      .map((v) => v.sale_price_vnd ?? v.list_price_vnd ?? 0)
      .filter((p) => p > 0);
    const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const primarySku = info.variants[0]?.sku || info.spu_code || info.slug;
    const inStock = info.variants.some((v) => (v.available ?? 0) > 0);
    const imageUrls = resolveProductImageUrls(info.images);

    productJsonLd = buildProductJsonLd({
      name: info.name,
      slug: info.slug,
      description:
        info.description?.trim() ||
        `Sản phẩm ${info.name} chính hãng tại KOMA STUDIO — giao toàn quốc, đổi trả 7 ngày.`,
      priceVnd: minPrice,
      imageUrls,
      sku: primarySku,
      productGroupId: info.spu_code || info.slug,
      inStock,
      categoryName: info.category_name,
      variants: info.variants
        .filter((v) => v.sku)
        .map((v) => ({
          sku: v.sku!,
          color: v.color ?? null,
          size: v.size ?? null,
          priceVnd: v.sale_price_vnd ?? v.list_price_vnd ?? minPrice,
          inStock: (v.available ?? 0) > 0,
        })),
      ratingValue: reviewsSeo?.averageRating ?? undefined,
      reviewCount: reviewsSeo?.total ?? 0,
      reviews: reviewsSeo?.reviews ?? [],
    });
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      {productJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(productJsonLd) }}
        />
      ) : null}
      <ProductDetail slug={slug} />
    </>
  );
}

export default function ProductDetailPage({ params }: PageProps) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10">
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải sản phẩm…</p>}>
        <ProductRoute params={params} />
      </Suspense>
    </main>
  );
}
