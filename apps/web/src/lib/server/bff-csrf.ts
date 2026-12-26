import "server-only";

import { type NextRequest, NextResponse } from "next/server";

export interface BffCsrfOptions {
  /**
   * "mutation": strict Fetch Metadata + Origin/Referer validation for POST/PUT/PATCH/DELETE.
   * "export": blocks cross-site requests on cookie-authenticated GET download routes.
   */
  mode: "mutation" | "export";
}

function extractOrigin(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return `${parsed.protocol}//${parsed.host}`.toLowerCase();
    }
  } catch {
    return null;
  }
  return null;
}

function getAllowedOrigins(request: NextRequest): Set<string> {
  const allowed = new Set<string>();
  const host = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host ||
    ""
  )
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  const configuredSite = extractOrigin(process.env.NEXT_PUBLIC_SITE_URL || null);
  if (configuredSite) {
    allowed.add(configuredSite);
  }
  return allowed;
}

/**
 * Defense-in-depth CSRF & Fetch Metadata guard for internal Next.js BFF routes
 * that forward requests upstream with X-Admin-Secret.
 * Returns null if allowed, or a 403 RFC 7807 NextResponse if blocked.
 */
export function validateBffCsrf(
  request: NextRequest,
  options: BffCsrfOptions,
): NextResponse | null {
  const hasSessionCookie = Boolean(
    request.cookies.get("koma_access_token")?.value?.trim() ||
      request.cookies.get("koma_refresh_token")?.value?.trim(),
  );
  const authHeader = request.headers.get("authorization") || "";
  const hasBearer = authHeader.toLowerCase().startsWith("bearer ");

  // Bearer-only S2S/CLI calls without browser session cookies are not CSRF-vulnerable.
  if (!hasSessionCookie && hasBearer) {
    return null;
  }

  const secFetchSite = (request.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  const rawOrigin = (request.headers.get("origin") || "").trim();
  const reqOrigin = extractOrigin(rawOrigin) || extractOrigin(request.headers.get("referer"));
  const isProd = process.env.NODE_ENV === "production";

  let blockedReason: string | null = null;

  if (secFetchSite === "cross-site") {
    blockedReason = "sec_fetch_site_cross_site";
  } else if (rawOrigin.toLowerCase() === "null") {
    blockedReason = "null_origin";
  } else if (reqOrigin !== null) {
    const allowed = getAllowedOrigins(request);
    if (!allowed.has(reqOrigin)) {
      blockedReason = `disallowed_origin:${reqOrigin}`;
    }
  } else if (options.mode === "mutation" && isProd) {
    // Fail-closed in production when browser sends neither Origin nor Referer on a mutation.
    if (secFetchSite !== "same-origin" && secFetchSite !== "none") {
      blockedReason = "missing_origin_and_referer";
    }
  }

  if (blockedReason === null) {
    return null;
  }

  return NextResponse.json(
    {
      type: "about:blank",
      title: "Forbidden",
      status: 403,
      code: "CSRF_BLOCKED",
      detail: "Cross-origin request blocked by BFF CSRF policy.",
      instance: request.nextUrl.pathname,
      request_id: crypto.randomUUID(),
    },
    {
      status: 403,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        Vary: "Sec-Fetch-Site, Origin",
      },
    },
  );
}
