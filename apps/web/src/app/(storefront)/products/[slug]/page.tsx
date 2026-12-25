import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import { ProductDetail } from "./ProductDetail";

interface PageProps {
  params: Promise<{ slug: string }>;
}

interface ProductSeoInfo {
  name: string;
  description: string | null;
}

async function fetchProductSeoInfo(slug: string): Promise<ProductSeoInfo | null> {
  const apiBase =
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8105";
  const base = apiBase.replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/api/v1/catalog/products/${encodeURIComponent(slug)}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { name?: string; description?: string | null };
    if (!data?.name) return null;
    return { name: data.name, description: data.description ?? null };
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const info = await fetchProductSeoInfo(slug);
  const displayName = info?.name || slug.replace(/-/g, " ");
  const description =
    info?.description?.trim() ||
    `Chi tiết sản phẩm ${displayName} tại KOMA STUDIO — thời trang đa kênh, gợi ý bằng AI.`;
  return {
    title: `${displayName} | KOMA STUDIO`,
    description,
    alternates: { canonical: `/products/${slug}` },
    openGraph: {
      title: `${displayName} | KOMA STUDIO`,
      description,
      url: `/products/${slug}`,
      type: "website",
      locale: "vi_VN",
      siteName: "KOMA STUDIO",
    },
  };
}

/** Reads `params` at request time, so it must live inside <Suspense> (cacheComponents). */
async function ProductRoute({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const info = await fetchProductSeoInfo(slug);
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Bộ sưu tập", path: "/products" },
    { name: info?.name || slug, path: `/products/${slug}` },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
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
