import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AiSearchPanel } from "@/components/ai/AiSearchPanel";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Tìm kiếm bằng AI | KOMA STUDIO",
  description:
    "Tìm sản phẩm theo phong cách, chất liệu bằng ngôn ngữ tự nhiên hoặc tải ảnh để tìm sản phẩm tương đồng.",
  alternates: { canonical: "/search" },
};

export default function SearchPage() {
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Khám phá AI", path: "/search" },
  ]);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Khám phá bằng AI</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Mô tả điều bạn đang tìm (ví dụ: “áo khoác denim form rộng”) hoặc tải ảnh mẫu.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải công cụ tìm kiếm…</p>}>
        <AiSearchPanel />
      </Suspense>
    </main>
  );
}
