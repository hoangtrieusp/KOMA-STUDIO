import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import { ProductDetail } from "./ProductDetail";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const readable = slug.replace(/-/g, " ");
  return {
    title: `${readable} | KOMA STUDIO`,
    description: `Chi tiết sản phẩm ${readable} tại KOMA STUDIO — thời trang đa kênh, gợi ý bằng AI.`,
    alternates: { canonical: `/products/${slug}` },
    openGraph: {
      title: `${readable} | KOMA STUDIO`,
      description: `Khám phá ${readable} tại KOMA STUDIO.`,
      url: `/products/${slug}`,
      type: "website",
    },
  };
}

/** Reads `params` at request time, so it must live inside <Suspense> (cacheComponents). */
async function ProductRoute({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Bộ sưu tập", path: "/products" },
    { name: slug, path: `/products/${slug}` },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }}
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
