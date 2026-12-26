/**
 * Technical SEO JSON-LD builders & canonical site URL for KOMA STUDIO Storefront.
 * Compliant with Google Search Central 2025-2026 Merchant Listings & ProductGroup specs.
 */

export interface ProductReviewSeoInput {
  author: string;
  rating: number;
  comment: string;
  createdAt?: string | null;
}

export interface ProductVariantSeoInput {
  sku: string;
  color?: string | null;
  size?: string | null;
  priceVnd: number;
  inStock: boolean;
}

export interface ProductSeoInput {
  name: string;
  slug: string;
  description: string;
  priceVnd: number;
  imageUrl?: string;
  imageUrls?: string[];
  sku: string;
  productGroupId?: string | null;
  inStock: boolean;
  categoryName?: string | null;
  variants?: ProductVariantSeoInput[];
  ratingValue?: number;
  reviewCount?: number;
  reviews?: ProductReviewSeoInput[];
}

import { SITE_URL } from "@/lib/site-config";

export { SITE_URL };

function getVerifiedSameAs(): string[] {
  const candidates = [
    process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK_URL,
    process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL,
    process.env.NEXT_PUBLIC_SOCIAL_TIKTOK_URL,
    process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE_URL,
  ];
  return candidates
    .map((u) => u?.trim() ?? "")
    .filter((u) => u.startsWith("https://"));
}

export interface ClothingStoreSeoInput {
  code: string;
  name: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  openingHours?: string | null;
}

export function buildClothingStoreJsonLd(
  store: ClothingStoreSeoInput,
): Record<string, unknown> {
  const sameAs = getVerifiedSameAs();
  const hoursMatch = store.openingHours?.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
  return {
    "@context": "https://schema.org",
    "@type": "ClothingStore",
    name: "KOMA STUDIO",
    alternateName: store.name,
    branchCode: store.code,
    url: `${SITE_URL}/stores`,
    image: `${SITE_URL}/opengraph-image`,
    ...(store.phone ? { telephone: store.phone } : {}),
    address: {
      "@type": "PostalAddress",
      ...(store.address ? { streetAddress: store.address } : {}),
      ...(store.city ? { addressLocality: store.city } : {}),
      addressCountry: "VN",
    },
    ...(typeof store.latitude === "number" && typeof store.longitude === "number"
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: store.latitude,
            longitude: store.longitude,
          },
        }
      : {}),
    ...(hoursMatch
      ? {
          openingHoursSpecification: [
            {
              "@type": "OpeningHoursSpecification",
              dayOfWeek: [
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Saturday",
                "Sunday",
              ],
              opens: hoursMatch[1],
              closes: hoursMatch[2],
            },
          ],
        }
      : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    hasMerchantReturnPolicy: buildMerchantReturnPolicy(),
  };
}

function buildMerchantReturnPolicy(): Record<string, unknown> {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "VN",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: 14,
    returnMethod: [
      "https://schema.org/ReturnByMail",
      "https://schema.org/ReturnInStore",
    ],
    returnFees: "https://schema.org/FreeReturn",
  };
}

function buildOfferSchema(params: {
  url: string;
  priceVnd: number;
  inStock: boolean;
  priceValidUntil: string;
}): Record<string, unknown> {
  const price = Math.max(0, Math.trunc(params.priceVnd));
  const shippingCost = price >= 500_000 ? 0 : 30_000;
  return {
    "@type": "Offer",
    url: params.url,
    priceCurrency: "VND",
    price,
    priceValidUntil: params.priceValidUntil,
    itemCondition: "https://schema.org/NewCondition",
    availability: params.inStock
      ? "https://schema.org/InStock"
      : "https://schema.org/OutOfStock",
    seller: {
      "@type": "Organization",
      name: "KOMA STUDIO",
    },
    hasMerchantReturnPolicy: buildMerchantReturnPolicy(),
    shippingDetails: {
      "@type": "OfferShippingDetails",
      shippingRate: {
        "@type": "MonetaryAmount",
        value: shippingCost,
        currency: "VND",
      },
      shippingDestination: {
        "@type": "DefinedRegion",
        addressCountry: "VN",
      },
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        handlingTime: {
          "@type": "QuantitativeValue",
          minValue: 0,
          maxValue: 1,
          unitCode: "DAY",
        },
        transitTime: {
          "@type": "QuantitativeValue",
          minValue: 1,
          maxValue: 4,
          unitCode: "DAY",
        },
      },
    },
  };
}

export function buildWebSiteJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "KOMA STUDIO",
    alternateName: ["Koma Studio", "KOMA"],
    url: SITE_URL,
    inLanguage: "vi-VN",
  };
}

function buildShippingService(): Record<string, unknown> {
  return {
    "@type": "ShippingService",
    name: "Giao hàng toàn quốc KOMA STUDIO",
    description:
      "Miễn phí vận chuyển cho đơn từ 500.000đ; đơn dưới 500.000đ phí đồng giá 30.000đ. Giao dự kiến 1–4 ngày làm việc.",
    shippingConditions: {
      "@type": "ShippingConditions",
      shippingDestination: {
        "@type": "DefinedRegion",
        addressCountry: "VN",
      },
      shippingRate: {
        "@type": "MonetaryAmount",
        value: 30_000,
        currency: "VND",
      },
      freeShippingThreshold: {
        "@type": "MonetaryAmount",
        value: 500_000,
        currency: "VND",
      },
    },
  };
}

export function buildOnlineStoreJsonLd(): Record<string, unknown> {
  const sameAs = getVerifiedSameAs();
  return {
    "@context": "https://schema.org",
    "@type": "OnlineStore",
    name: "KOMA STUDIO",
    alternateName: ["Koma Studio", "KOMA"],
    url: SITE_URL,
    logo: `${SITE_URL}/opengraph-image`,
    description:
      "Thương hiệu thời trang tối giản và phụ kiện đa kênh KOMA STUDIO — miễn phí vận chuyển từ 500.000đ, đổi trả miễn phí 14 ngày, nhận tại cửa hàng và thanh toán VietQR/COD.",
    telephone: "+84-1900-636-899",
    email: "cskh@komastudio.vn",
    address: {
      "@type": "PostalAddress",
      streetAddress: "216 Võ Văn Ngân",
      addressLocality: "Thủ Đức",
      addressRegion: "TP. Hồ Chí Minh",
      addressCountry: "VN",
    },
    ...(sameAs.length > 0 ? { sameAs } : {}),
    hasMerchantReturnPolicy: buildMerchantReturnPolicy(),
    hasShippingService: buildShippingService(),
  };
}

export interface ItemListSeoEntry {
  name: string;
  slug: string;
  imageUrl?: string;
}

export function buildItemListJsonLd(
  items: ReadonlyArray<ItemListSeoEntry>,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Bộ sưu tập sản phẩm KOMA STUDIO",
    numberOfItems: items.length,
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      url: `${SITE_URL}/products/${item.slug}`,
      ...(item.imageUrl ? { image: item.imageUrl } : {}),
    })),
  };
}

export function buildOrganizationJsonLd(): Record<string, unknown> {
  const sameAs = getVerifiedSameAs();
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "KOMA STUDIO",
    url: SITE_URL,
    logo: `${SITE_URL}/opengraph-image`,
    description:
      "Thương hiệu thời trang tối giản và phụ kiện KOMA STUDIO — miễn phí giao hàng từ 500.000đ, đổi trả 14 ngày tại cửa hàng TP. Hồ Chí Minh & Hà Nội hoặc trực tuyến.",
    ...(sameAs.length > 0 ? { sameAs } : {}),
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      telephone: "+84-1900-636-899",
      email: "cskh@komastudio.vn",
      areaServed: "VN",
      availableLanguage: ["vi", "en"],
    },
    hasMerchantReturnPolicy: buildMerchantReturnPolicy(),
  };
}

export function buildProductJsonLd(input: ProductSeoInput): Record<string, unknown> {
  const rawImages = [
    ...(input.imageUrls ?? []),
    ...(input.imageUrl ? [input.imageUrl] : []),
  ].filter((u) => typeof u === "string" && u.trim().length > 0);
  const absoluteImages = Array.from(
    new Set(
      rawImages.map((u) =>
        u.startsWith("http://") || u.startsWith("https://")
          ? u
          : `${SITE_URL}${u.startsWith("/") ? u : `/${u}`}`,
      ),
    ),
  );
  if (absoluteImages.length === 0) {
    absoluteImages.push(`${SITE_URL}/opengraph-image`);
  }

  const productUrl = `${SITE_URL}/products/${input.slug}`;
  const priceValidUntil = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const ratingBlock: Record<string, unknown> = {};
  if (input.ratingValue && input.reviewCount && input.reviewCount > 0) {
    ratingBlock.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(input.ratingValue.toFixed(2)),
      reviewCount: input.reviewCount,
      bestRating: 5,
      worstRating: 1,
    };
  }
  if (input.reviews && input.reviews.length > 0) {
    ratingBlock.review = input.reviews.slice(0, 5).map((r) => ({
      "@type": "Review",
      author: {
        "@type": "Person",
        name: r.author || "Khách hàng KOMA STUDIO",
      },
      reviewRating: {
        "@type": "Rating",
        ratingValue: Math.max(1, Math.min(5, Math.round(r.rating))),
        bestRating: 5,
        worstRating: 1,
      },
      reviewBody: r.comment,
      ...(r.createdAt ? { datePublished: r.createdAt.slice(0, 10) } : {}),
    }));
  }

  // Emit Google ProductGroup + hasVariant when apparel item has multiple size/color variants
  const variants = (input.variants ?? []).filter((v) => v.sku && v.priceVnd > 0);
  if (variants.length >= 2) {
    const variesBy: string[] = [];
    if (new Set(variants.map((v) => v.color).filter(Boolean)).size > 1) {
      variesBy.push("https://schema.org/color");
    }
    if (new Set(variants.map((v) => v.size).filter(Boolean)).size > 1) {
      variesBy.push("https://schema.org/size");
    }
    if (variesBy.length === 0) variesBy.push("https://schema.org/size");

    return {
      "@context": "https://schema.org",
      "@type": "ProductGroup",
      name: input.name,
      description: input.description,
      url: productUrl,
      productGroupID: input.productGroupId || input.sku,
      brand: { "@type": "Brand", name: "KOMA STUDIO" },
      ...(input.categoryName ? { category: input.categoryName } : {}),
      variesBy,
      ...ratingBlock,
      hasVariant: variants.slice(0, 20).map((v) => ({
        "@type": "Product",
        sku: v.sku,
        name: [input.name, v.color, v.size].filter(Boolean).join(" - "),
        image: absoluteImages,
        ...(v.color ? { color: v.color } : {}),
        ...(v.size ? { size: v.size } : {}),
        offers: buildOfferSchema({
          url: productUrl,
          priceVnd: v.priceVnd,
          inStock: v.inStock,
          priceValidUntil,
        }),
      })),
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    description: input.description,
    image: absoluteImages,
    sku: input.sku,
    brand: { "@type": "Brand", name: "KOMA STUDIO" },
    ...(input.categoryName ? { category: input.categoryName } : {}),
    offers: buildOfferSchema({
      url: productUrl,
      priceVnd: input.priceVnd,
      inStock: input.inStock,
      priceValidUntil,
    }),
    ...ratingBlock,
  };
}

export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<{ name: string; path: string }>,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: `${SITE_URL}${item.path.startsWith("/") ? item.path : `/${item.path}`}`,
    })),
  };
}
