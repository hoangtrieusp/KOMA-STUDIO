/**
 * Technical SEO JSON-LD builders for KOMA STUDIO Storefront (Rubric B).
 */

export interface ProductSeoInput {
  name: string;
  slug: string;
  description: string;
  priceVnd: number;
  imageUrl: string;
  sku: string;
  inStock: boolean;
  ratingValue?: number;
  reviewCount?: number;
}

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://koma-studio.vercel.app").replace(
  /\/$/,
  "",
);

export function buildOrganizationJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "KOMA STUDIO",
    url: SITE_URL,
    logo: `${SITE_URL}/favicon.ico`,
  };
}

export function buildProductJsonLd(input: ProductSeoInput): Record<string, unknown> {
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    description: input.description,
    image: [input.imageUrl],
    sku: input.sku,
    brand: { "@type": "Brand", name: "KOMA STUDIO" },
    offers: {
      "@type": "Offer",
      url: `${SITE_URL}/products/${input.slug}`,
      priceCurrency: "VND",
      price: Math.trunc(input.priceVnd),
      availability: input.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
  };
  if (input.ratingValue && input.reviewCount && input.reviewCount > 0) {
    schema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(input.ratingValue.toFixed(2)),
      reviewCount: input.reviewCount,
    };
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
