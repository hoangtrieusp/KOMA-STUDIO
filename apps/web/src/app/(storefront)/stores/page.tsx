import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import { Suspense } from "react";
import { buildBreadcrumbJsonLd, buildClothingStoreJsonLd } from "@/lib/seo";
import { SERVER_API_BASE } from "@/lib/server-api-config";
import { StoreLocatorClient } from "./StoreLocatorClient";

interface StoreLocationResponse {
  items?: Array<{
    code?: string;
    name?: string;
    address?: string | null;
    city?: string | null;
    phone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    opening_hours?: string | null;
    is_hub?: boolean;
  }>;
}

async function fetchStoreSchemas(): Promise<Array<Record<string, unknown>>> {
  try {
    const res = await fetch(`${SERVER_API_BASE}/api/v1/catalog/stores`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as StoreLocationResponse;
    return (data.items ?? [])
      .filter((s) => Boolean(s.code && s.name && !s.is_hub))
      .map((s) =>
        buildClothingStoreJsonLd({
          code: s.code!,
          name: s.name!,
          address: s.address,
          city: s.city,
          phone: s.phone,
          latitude: s.latitude,
          longitude: s.longitude,
          openingHours: s.opening_hours,
        }),
      );
  } catch {
    return [];
  }
}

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

async function StoreSchemasJsonLd() {
  const storeSchemas = await fetchStoreSchemas();
  return (
    <>
      {storeSchemas.map((schema, idx) => (
        <script
          key={String(schema.branchCode ?? idx)}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(schema) }}
        />
      ))}
    </>
  );
}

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
      <Suspense fallback={null}>
        <StoreSchemasJsonLd />
      </Suspense>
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
