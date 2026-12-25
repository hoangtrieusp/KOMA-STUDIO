import { safeJsonLd } from "@/lib/json-ld";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketingCampaignHub } from "./MarketingCampaignHub";
import { NewsletterSignup } from "./NewsletterSignup";

export const metadata: Metadata = {
  title: "Ưu đãi, Flash Sale & Chiến dịch",
  description:
    "Trung tâm ưu đãi KOMA STUDIO: kho mã giảm giá Flash Sale thời gian thực, chiến dịch UTM, đối tác Affiliate và đăng ký bản tin thành viên.",
  alternates: { canonical: "/marketing" },
  openGraph: {
    title: "Ưu đãi, Flash Sale & Chiến dịch | KOMA STUDIO",
    description:
      "Trung tâm ưu đãi KOMA STUDIO: kho mã giảm giá Flash Sale thời gian thực, chiến dịch UTM và đối tác Affiliate.",
    url: "/marketing",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Ưu đãi, Flash Sale & Chiến dịch | KOMA STUDIO",
    description:
      "Trung tâm ưu đãi KOMA STUDIO: kho mã giảm giá Flash Sale thời gian thực, chiến dịch UTM và đối tác Affiliate.",
    images: ["/opengraph-image"],
  },
};

export default function MarketingPage() {
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Ưu đãi & Chiến dịch", path: "/marketing" },
  ]);

  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Ưu đãi, Flash Sale &amp; Bản tin
        </h1>
        <p className="mt-1.5 text-sm text-stone-600">
          Nhận mã giảm giá theo thời gian thực, theo dõi chiến dịch tiếp thị đa kênh và quản lý tùy
          chọn nhận bản tin KOMA STUDIO.
        </p>
      </header>

      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải chương trình ưu đãi…</p>}>
        <MarketingCampaignHub />
      </Suspense>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-stone-900">
          Đăng ký nhận bản tin khuyến mãi (Chuẩn bảo vệ dữ liệu cá nhân VN)
        </h2>
        <p className="mt-1 text-xs text-stone-500">
          Nhận thông báo bộ sưu tập mới và ưu đãi sớm qua Email gắn nhãn <strong>[QC]</strong> (tối
          đa 2 email/tuần, không quá 3 email/24 giờ). Hủy đăng ký 1 chạm bất cứ lúc nào theo Luật
          Bảo vệ dữ liệu cá nhân 91/2025/QH15 &amp; NĐ 91/2020/NĐ-CP.
        </p>
        <div className="mt-4">
          <Suspense fallback={<p className="text-sm text-stone-500">Đang tải biểu mẫu…</p>}>
            <NewsletterSignup />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
