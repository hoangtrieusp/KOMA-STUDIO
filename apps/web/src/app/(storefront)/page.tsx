import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, MapPin, QrCode, Search, Sparkles, Truck } from "lucide-react";
import { RecommendationsCarousel } from "@/components/ai/RecommendationsCarousel";
import { HeroShowcase, type FeaturedProduct } from "@/components/storefront/HeroShowcase";
import { safeJsonLd } from "@/lib/json-ld";
import { buildOnlineStoreJsonLd, buildWebSiteJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: { absolute: "KOMA STUDIO — Thời trang tối giản & Phụ kiện đa kênh" },
  description:
    "Bộ sưu tập thời trang tối giản KOMA STUDIO — miễn phí vận chuyển từ 500.000đ, đổi trả miễn phí 14 ngày, nhận tại cửa hàng và thanh toán VietQR/COD an toàn.",
  alternates: { canonical: "/" },
};

import { SERVER_API_BASE } from "@/lib/server-api-config";

const API_BASE = SERVER_API_BASE;

async function fetchHeroProducts(): Promise<FeaturedProduct[]> {
  "use cache";
  try {
    const res = await fetch(`${API_BASE}/api/v1/catalog/products?sort=newest&page=1&page_size=2`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: FeaturedProduct[] };
    return Array.isArray(data.items) ? data.items.slice(0, 2) : [];
  } catch {
    return [];
  }
}

async function HeroShowcaseSsr() {
  const initialItems = await fetchHeroProducts();
  return <HeroShowcase initialItems={initialItems} />;
}

const VALUE_PROPS = [
  {
    icon: Sparkles,
    title: "Gợi ý cá nhân hóa",
    body: "Đề xuất sản phẩm phù hợp với phong cách và lịch sử xem của bạn.",
  },
  {
    icon: MapPin,
    title: "Nhận tại cửa hàng",
    body: "Đặt trực tuyến, nhận nhanh tại chi nhánh Thủ Đức chỉ trong vài giờ.",
  },
  {
    icon: QrCode,
    title: "Thanh toán QR",
    body: "Quét VietQR từ payOS hoặc chọn COD khi nhận hàng.",
  },
  {
    icon: Truck,
    title: "Giao toàn quốc",
    body: "Miễn phí vận chuyển cho đơn từ 500.000 ₫.",
  },
] as const;

export default function StorefrontHomePage() {
  const websiteSchema = buildWebSiteJsonLd();
  const onlineStoreSchema = buildOnlineStoreJsonLd();

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(websiteSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(onlineStoreSchema) }}
      />
      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-12 sm:py-16 md:grid-cols-[1.1fr_1fr] md:items-center">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.2em] text-[var(--color-koma-accent)] uppercase">
              Bộ sưu tập mới · 2026
            </p>
            <h1 className="mt-3 text-3xl leading-tight font-bold tracking-tight sm:text-4xl md:text-5xl">
              Thời trang tối giản,{" "}
              <br />
              chuẩn phong cách riêng.
            </h1>
            <p className="mt-4 max-w-lg text-sm text-neutral-600 sm:text-base">
              KOMA STUDIO là hệ thống thời trang đa kênh: mua trực tuyến, thử trực tiếp tại cửa hàng
              và nhận gợi ý trang phục phù hợp với gu của bạn.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/products"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
              >
                Xem bộ sưu tập
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/search"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-neutral-300 px-5 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100"
              >
                <Search className="h-4 w-4 text-neutral-700" aria-hidden="true" />
                Tìm theo ảnh hoặc mô tả
              </Link>
              <Link
                href="/stores"
                className="inline-flex min-h-[44px] items-center rounded-lg border border-neutral-200 px-4 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100"
              >
                Cửa hàng gần bạn
              </Link>
            </div>
          </div>

          <Suspense
            fallback={
              <div className="grid grid-cols-2 gap-3" aria-busy="true">
                <div className="aspect-[3/4] animate-pulse rounded-2xl bg-neutral-100" />
                <div className="mt-6 aspect-[3/4] animate-pulse rounded-2xl bg-neutral-100" />
              </div>
            }
          >
            <HeroShowcaseSsr />
          </Suspense>
        </div>
      </section>

      <section aria-label="Cam kết dịch vụ" className="border-b border-neutral-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
          {VALUE_PROPS.map(({ icon: Icon, title, body }) => (
            <div key={title} className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100">
                <Icon className="h-4 w-4 text-neutral-800" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold">{title}</h2>
                <p className="mt-0.5 text-xs text-neutral-600">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <RecommendationsCarousel surface="S1" title="Gợi ý dành cho bạn" />
      </div>
    </main>
  );
}
