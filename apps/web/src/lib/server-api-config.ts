/**
 * Server-only backend API base URL resolver.
 * Never import this module from Client Components.
 */

function normalizeOrigin(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const SERVER_API_BASE = normalizeOrigin(
  process.env.INTERNAL_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL,
  "http://127.0.0.1:8000",
);
