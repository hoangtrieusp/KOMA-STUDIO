import type { Metadata } from "next";
import { Suspense } from "react";
import { AiSearchPanel } from "@/components/ai/AiSearchPanel";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Bộ sưu tập sản phẩm | KOMA STUDIO",
  description:
    "Khám phá bộ sưu tập thời trang và phụ kiện KOMA STUDIO, lọc theo danh mục, kích cỡ và màu sắc.",
  alternates: { canonical: "/products" },
  openGraph: {
    title: "Bộ sưu tập sản phẩm | KOMA STUDIO",
    description: "Bộ sưu tập thời trang và phụ kiện đa kênh KOMA STUDIO.",
    url: "/products",
    type: "website",
  },
};

export default function ProductsPage() {
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Bộ sưu tập", path: "/products" },
  ]);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }}
      />
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Bộ sưu tập</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Lọc theo danh mục, kích cỡ, màu sắc hoặc mô tả bằng AI.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải bộ lọc…</p>}>
        <AiSearchPanel limit={12} />
      </Suspense>
      <RecommendationsCarousel surface="S2" title="Phối cùng phong cách" />
    </main>
  );
}
