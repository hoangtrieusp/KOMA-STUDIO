import type { MetadataRoute } from "next";
import { EDITORIAL_GUIDES } from "@/lib/guides";
import { SITE_URL } from "@/lib/seo";

interface CatalogSitemapItem {
  slug?: string;
  updated_at?: string | null;
}

interface CatalogSitemapPage {
  items?: CatalogSitemapItem[];
  total?: number;
}

import { SERVER_API_BASE } from "@/lib/server-api-config";

const API_BASE = SERVER_API_BASE;

const CATALOG_PAGE_SIZE = 60; // Backend /api/v1/catalog/products enforces page_size <= 60
const MAX_SITEMAP_PAGES = 10;
const STATIC_RELEASE_DATE = new Date("2026-12-26T00:00:00.000Z");

async function fetchCatalogPage(page: number): Promise<CatalogSitemapPage | null> {
  try {
    const res = await fetch(
      `${API_BASE}/api/v1/catalog/products?page=${page}&page_size=${CATALOG_PAGE_SIZE}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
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

  for (const item of allItems) {
    const slug = item.slug?.trim();
    if (!slug || seen.has(slug) || /demo/i.test(slug)) continue;
    seen.add(slug);
    const parsedDate = item.updated_at ? new Date(item.updated_at) : null;
    const validLastMod =
      parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : STATIC_RELEASE_DATE;
    entries.push({
      url: `${SITE_URL}/products/${encodeURIComponent(slug)}`,
      lastModified: validLastMod,
    });
  }

  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: STATIC_RELEASE_DATE },
    { url: `${SITE_URL}/products`, lastModified: STATIC_RELEASE_DATE },
    { url: `${SITE_URL}/stores`, lastModified: STATIC_RELEASE_DATE },
    { url: `${SITE_URL}/marketing`, lastModified: STATIC_RELEASE_DATE },
    { url: `${SITE_URL}/privacy`, lastModified: STATIC_RELEASE_DATE },
    { url: `${SITE_URL}/terms`, lastModified: STATIC_RELEASE_DATE },
  ];

  const guideEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/cam-nang`, lastModified: STATIC_RELEASE_DATE },
    ...EDITORIAL_GUIDES.map((g) => ({
      url: `${SITE_URL}/cam-nang/${g.slug}`,
      lastModified: new Date(`${g.updatedAt}T00:00:00.000Z`),
    })),
  ];

  const productEntries = await fetchProductSitemapEntries();
  return [...staticEntries, ...guideEntries, ...productEntries];
}
