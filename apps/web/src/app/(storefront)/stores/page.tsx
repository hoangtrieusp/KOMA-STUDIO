import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import { Suspense } from "react";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import { StoreLocatorClient } from "./StoreLocatorClient";

export const metadata: Metadata = {
  title: "Hệ thống cửa hàng",
  description:
    "Tra cứu địa chỉ, giờ mở cửa và bản đồ chỉ đường các chi nhánh KOMA STUDIO tại TP. Hồ Chí Minh và Hà Nội.",
  alternates: { canonical: "/stores" },
  openGraph: {
    title: "Hệ thống cửa hàng | KOMA STUDIO",
    description:
      "Tra cứu địa chỉ, giờ mở cửa và bản đồ chỉ đường các chi nhánh KOMA STUDIO tại TP. Hồ Chí Minh và Hà Nội.",
    url: "/stores",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Hệ thống cửa hàng | KOMA STUDIO",
    description:
      "Tra cứu địa chỉ, giờ mở cửa và bản đồ chỉ đường các chi nhánh KOMA STUDIO tại TP. Hồ Chí Minh và Hà Nội.",
    images: ["/opengraph-image"],
  },
};

export default function StoresPage() {
  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Trang chủ", path: "/" },
    { name: "Hệ thống cửa hàng", path: "/stores" },
  ]);

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumb) }}
      />
      <Suspense
        fallback={
          <div className="mx-auto max-w-4xl px-4 py-8 text-sm text-neutral-500">
            Đang tải bản đồ cửa hàng...
          </div>
        }
      >
        <StoreLocatorClient />
      </Suspense>
    </main>
  );
}
