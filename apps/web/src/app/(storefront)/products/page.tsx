import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AiSearchPanel } from "@/components/ai/AiSearchPanel";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";
import {
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  type ItemListSeoEntry,
} from "@/lib/seo";
import { SERVER_API_BASE } from "@/lib/server-api-config";

interface ProductsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function hasFilterParams(params: Record<string, string | string[] | undefined>): boolean {
  const filterKeys = ["q", "category", "color", "size", "sort", "min_price", "max_price"];
  for (const key of filterKeys) {
    const val = params[key];
    if (typeof val === "string" && val.trim().length > 0) return true;
    if (Array.isArray(val) && val.some((v) => v.trim().length > 0)) return true;
  }
  const page = params.page;
  if (typeof page === "string" && page.trim() !== "" && page.trim() !== "1") return true;
  return false;
}

export async function generateMetadata({ searchParams }: ProductsPageProps): Promise<Metadata> {
  const resolved = await searchParams;
  const isFiltered = hasFilterParams(resolved);

  return {
    title: "Bộ sưu tập sản phẩm",
    description:
      "Khám phá bộ sưu tập thời trang và phụ kiện KOMA STUDIO, lọc theo danh mục, kích cỡ và màu sắc.",
    alternates: { canonical: "/products" },
    ...(isFiltered ? { robots: { index: false, follow: true } } : {}),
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
}

interface CatalogListItemApi {
  name?: string;
  slug?: string;
}

async function fetchPlpItemList(): Promise<ItemListSeoEntry[]> {
  "use cache";
  try {
    const res = await fetch(
      `${SERVER_API_BASE}/api/v1/catalog/products?sort=newest&page=1&page_size=12`,
      {
        next: { revalidate: 300 },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: CatalogListItemApi[] };
    const items = Array.isArray(data.items) ? data.items : [];
    return items
      .filter((item): item is { name: string; slug: string } =>
        Boolean(item.name && item.slug),
      )
      .slice(0, 12)
      .map((item) => ({ name: item.name, slug: item.slug }));
  } catch {
    return [];
  }
}

async function PlpItemListJsonLd() {
  const entries = await fetchPlpItemList();
  if (entries.length === 0) return null;
  const schema = buildItemListJsonLd(entries);
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(schema) }}
    />
  );
}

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
      <Suspense fallback={null}>
        <PlpItemListJsonLd />
      </Suspense>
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
