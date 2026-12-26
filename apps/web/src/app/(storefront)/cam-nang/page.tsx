import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import Link from "next/link";
import { EDITORIAL_GUIDES } from "@/lib/guides";
import { buildBreadcrumbJsonLd, SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Cẩm nang phối đồ, chất liệu & chọn size",
  description:
    "Tổng hợp hướng dẫn thực tế về phối đồ tối giản, bảo quản chất liệu theo khí hậu Việt Nam và cách chọn size chuẩn phom tại KOMA STUDIO.",
  alternates: { canonical: "/cam-nang" },
  openGraph: {
    title: "Cẩm nang phối đồ, chất liệu & chọn size | KOMA STUDIO",
    description:
      "Hướng dẫn thực tế về capsule wardrobe tối giản, bảo quản vải bền phom và chọn size chuẩn tại KOMA STUDIO.",
    url: "/cam-nang",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
};

export default function GuidesHubPage() {
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Cẩm nang", path: "/cam-nang" },
  ]);
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Cẩm nang KOMA STUDIO",
    description:
      "Tổng hợp hướng dẫn phối đồ tối giản, chọn chất liệu và bảo quản trang phục theo khí hậu Việt Nam.",
    url: `${SITE_URL}/cam-nang`,
    inLanguage: "vi-VN",
    hasPart: EDITORIAL_GUIDES.map((g) => ({
      "@type": "Article",
      headline: g.title,
      url: `${SITE_URL}/cam-nang/${g.slug}`,
      dateModified: g.updatedAt,
    })),
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(collectionSchema) }}
      />

      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-neutral-500">
        <Link href="/" className="hover:text-neutral-900 hover:underline">
          Trang chủ
        </Link>{" "}
        / <span className="text-neutral-800">Cẩm nang</span>
      </nav>

      <header className="mb-8 border-b border-neutral-200 pb-6">
        <p className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
          Kiến thức thực tế
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-neutral-900">
          Cẩm nang phối đồ, chất liệu &amp; chọn size
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-600">
          Hướng dẫn ngắn gọn, dễ áp dụng cho khí hậu Việt Nam — giúp bạn chọn đúng phom, phối đồ
          tối giản hằng ngày và giữ trang phục bền đẹp lâu hơn.
        </p>
      </header>

      <section className="grid gap-5 sm:grid-cols-2">
        {EDITORIAL_GUIDES.map((guide) => (
          <article
            key={guide.slug}
            className="flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-6 transition hover:border-neutral-400"
          >
            <div>
              <div className="flex items-center justify-between text-xs text-neutral-500">
                <span className="font-medium text-neutral-700">{guide.category}</span>
                <span>{guide.readTimeMinutes} phút đọc</span>
              </div>
              <h2 className="mt-2 text-lg font-semibold text-neutral-900">
                <Link
                  href={`/cam-nang/${guide.slug}`}
                  className="hover:underline focus-visible:underline"
                >
                  {guide.title}
                </Link>
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-neutral-600">{guide.summary}</p>
            </div>
            <div className="mt-4 pt-3 text-xs font-semibold text-neutral-900">
              <Link href={`/cam-nang/${guide.slug}`} className="hover:underline">
                Đọc hướng dẫn →
              </Link>
            </div>
          </article>
        ))}
      </section>

      <section className="mt-10 rounded-xl border border-neutral-200 bg-white p-6 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">Sẵn sàng áp dụng?</h2>
        <p className="mt-1 text-neutral-600">
          Khám phá bộ sưu tập tối giản hoặc ghé cửa hàng TP.HCM &amp; Hà Nội để thử trực tiếp chất
          liệu và phom dáng.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/products"
            className="rounded-lg bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            Xem bộ sưu tập
          </Link>
          <Link
            href="/stores"
            className="rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
          >
            Hệ thống cửa hàng
          </Link>
        </div>
      </section>
    </main>
  );
}
