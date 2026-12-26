/**
 * Centralized URL & host configuration (zero hardcoded production domains).
 *
 * Set `NEXT_PUBLIC_SITE_URL` and `INTERNAL_API_BASE_URL` in Vercel / local env
 * when moving KOMA STUDIO to a new domain or competition venue.
 */

function normalizeOrigin(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

const resolvedSiteUrl = normalizeOrigin(
  process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL,
  "http://localhost:3000",
);

export const SITE_URL = resolvedSiteUrl;

export const SITE_HOST = (() => {
  try {
    return new URL(resolvedSiteUrl).host.toLowerCase();
  } catch {
    return "localhost:3000";
  }
})();

export const SERVER_API_BASE = normalizeOrigin(
  process.env.INTERNAL_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL,
  "http://127.0.0.1:8000",
);
