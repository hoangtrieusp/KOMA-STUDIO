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

async function fetchProductSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];
  const seen = new Set<string>();
  const pageSize = 100;
  const maxPages = 5;

  for (let page = 1; page <= maxPages; page += 1) {
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/catalog/products?page=${page}&page_size=${pageSize}`,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        },
      );
      if (!res.ok) break;
      const data = (await res.json()) as CatalogSitemapPage;
      const items = data.items ?? [];
      if (items.length === 0) break;

      for (const item of items) {
        const slug = item.slug?.trim();
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        const parsedDate = item.updated_at ? new Date(item.updated_at) : null;
        const lastModified =
          parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
        entries.push({
          url: `${SITE_URL}/products/${encodeURIComponent(slug)}`,
          lastModified,
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }

      const total = typeof data.total === "number" ? data.total : 0;
      if (items.length < pageSize || (total > 0 && seen.size >= total)) {
        break;
      }
    } catch {
      break;
    }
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
