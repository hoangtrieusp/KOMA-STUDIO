import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AiSearchPanel } from "@/components/ai/AiSearchPanel";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Bộ sưu tập sản phẩm",
  description:
    "Khám phá bộ sưu tập thời trang và phụ kiện KOMA STUDIO, lọc theo danh mục, kích cỡ và màu sắc.",
  alternates: { canonical: "/products" },
  openGraph: {
    title: "Bộ sưu tập sản phẩm | KOMA STUDIO",
    description: "Bộ sưu tập thời trang và phụ kiện đa kênh KOMA STUDIO.",
    url: "/products",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Bộ sưu tập sản phẩm | KOMA STUDIO",
    description: "Bộ sưu tập thời trang và phụ kiện đa kênh KOMA STUDIO.",
    images: ["/opengraph-image"],
  },
};

export default function ProductsPage() {
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Bộ sưu tập", path: "/products" },
  ]);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-10 px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Bộ sưu tập</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Lọc theo danh mục, kích cỡ, giá bán hoặc tìm theo mô tả.
        </p>
      </header>

      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải danh mục…</p>}>
        <CatalogBrowser />
      </Suspense>

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="mb-3 text-base font-semibold">Tìm theo mô tả hoặc hình ảnh</h2>
        <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải công cụ tìm kiếm…</p>}>
          <AiSearchPanel limit={8} />
        </Suspense>
      </section>

      <RecommendationsCarousel surface="S4" title="Gợi ý nổi bật" />
    </main>
  );
}
