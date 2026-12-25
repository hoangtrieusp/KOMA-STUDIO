import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

interface CatalogSitemapItem {
  slug?: string;
  updated_at?: string | null;
}

interface CatalogSitemapPage {
  items?: CatalogSitemapItem[];
  total?: number;
}

const API_BASE = (
  process.env.INTERNAL_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://koma-api-9wbi.onrender.com"
).replace(/\/$/, "");

const CATALOG_PAGE_SIZE = 60; // Backend /api/v1/catalog/products enforces page_size <= 60
const MAX_SITEMAP_PAGES = 10;

async function fetchCatalogPage(page: number): Promise<CatalogSitemapPage | null> {
  try {
    const res = await fetch(
      `${API_BASE}/api/v1/catalog/products?page=${page}&page_size=${CATALOG_PAGE_SIZE}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) return null;
    return (await res.json()) as CatalogSitemapPage;
  } catch {
    return null;
  }
}

async function fetchProductSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const firstPage = await fetchCatalogPage(1);
  if (!firstPage?.items?.length) return [];

  const total = typeof firstPage.total === "number" ? firstPage.total : firstPage.items.length;
  const totalPages = Math.min(
    MAX_SITEMAP_PAGES,
    Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE)),
  );

  const extraPages =
    totalPages > 1
      ? await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, i) => fetchCatalogPage(i + 2)),
        )
      : [];

  const allItems = [
    ...firstPage.items,
    ...extraPages.flatMap((p) => p?.items ?? []),
  ];

  const entries: MetadataRoute.Sitemap = [];
  const seen = new Set<string>();
  const fallbackNow = new Date();

  for (const item of allItems) {
    const slug = item.slug?.trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const parsedDate = item.updated_at ? new Date(item.updated_at) : null;
    const lastModified =
      parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : fallbackNow;
    entries.push({
      url: `${SITE_URL}/products/${encodeURIComponent(slug)}`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }

  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${SITE_URL}/products`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/search`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/stores`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/marketing`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];

  const productEntries = await fetchProductSitemapEntries();
  return [...staticEntries, ...productEntries];
}
