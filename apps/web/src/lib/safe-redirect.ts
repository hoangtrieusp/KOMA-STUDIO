/**
 * OWASP-compliant same-origin relative redirect sanitizer.
 * Blocks protocol-relative ("//evil.com"), backslash ("/\evil.com"),
 * control-character, and external scheme ("https://", "javascript:") bypasses.
 */

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const DUMMY_ORIGIN = "https://koma.local";

export interface SafeRedirectOptions {
  requiredPrefix?: string;
  disallowedPrefixes?: readonly string[];
}

export function getSafeNextPath(
  raw: string | string[] | null | undefined,
  fallback = "/account",
  options?: SafeRedirectOptions,
): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== "string") return fallback;

  const trimmed = candidate.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    CONTROL_CHARS_RE.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, DUMMY_ORIGIN);
    if (parsed.origin !== DUMMY_ORIGIN) return fallback;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (!normalized.startsWith("/") || normalized.startsWith("//")) return fallback;

    if (options?.requiredPrefix && !normalized.startsWith(options.requiredPrefix)) {
      return fallback;
    }
    if (options?.disallowedPrefixes?.some((prefix) => normalized.startsWith(prefix))) {
      return fallback;
    }
    return normalized;
  } catch {
    return fallback;
  }
}
