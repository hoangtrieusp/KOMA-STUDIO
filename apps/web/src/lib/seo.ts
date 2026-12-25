/**
 * Technical SEO JSON-LD builders & canonical site URL for KOMA STUDIO Storefront.
 */

export interface ProductReviewSeoInput {
  author: string;
  rating: number;
  comment: string;
  createdAt?: string | null;
}

export interface ProductSeoInput {
  name: string;
  slug: string;
  description: string;
  priceVnd: number;
  imageUrl?: string;
  imageUrls?: string[];
  sku: string;
  inStock: boolean;
  categoryName?: string | null;
  ratingValue?: number;
  reviewCount?: number;
  reviews?: ProductReviewSeoInput[];
}

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://koma-studio-gold.vercel.app"
).replace(/\/$/, "");

export function buildOrganizationJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "KOMA STUDIO",
    url: SITE_URL,
    logo: `${SITE_URL}/opengraph-image`,
    description:
      "Thương hiệu thời trang & phụ kiện đa kênh KOMA STUDIO — đồng bộ Web, cửa hàng POS tại TP. Hồ Chí Minh & Hà Nội, Shopee và TikTok Shop.",
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      areaServed: "VN",
      availableLanguage: ["vi", "en"],
    },
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "VN",
      returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
      merchantReturnDays: 7,
      returnMethod: "https://schema.org/ReturnByMail",
      returnFees: "https://schema.org/FreeReturn",
    },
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

  const price = Math.max(0, Math.trunc(input.priceVnd));
  const shippingCost = price >= 500_000 ? 0 : 30_000;

  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    description: input.description,
    image: absoluteImages,
    sku: input.sku,
    brand: { "@type": "Brand", name: "KOMA STUDIO" },
    ...(input.categoryName ? { category: input.categoryName } : {}),
    offers: {
      "@type": "Offer",
      url: `${SITE_URL}/products/${input.slug}`,
      priceCurrency: "VND",
      price,
      itemCondition: "https://schema.org/NewCondition",
      availability: input.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "KOMA STUDIO",
      },
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "VN",
        returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: 7,
        returnMethod: "https://schema.org/ReturnByMail",
        returnFees: "https://schema.org/FreeReturn",
      },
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
    },
  };

  if (input.ratingValue && input.reviewCount && input.reviewCount > 0) {
    schema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(input.ratingValue.toFixed(2)),
      reviewCount: input.reviewCount,
      bestRating: 5,
      worstRating: 1,
    };
  }

  if (input.reviews && input.reviews.length > 0) {
    schema.review = input.reviews.slice(0, 5).map((r) => ({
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

  return schema;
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
