import { NextResponse, type NextRequest } from "next/server";
import { SERVER_API_BASE } from "@/lib/server-api-config";

/**
 * Runs before Next.js 16 Cache Components (PPR) flushes a 200 streaming shell on `/products/[slug]`.
 * Guarantees a true HTTP 404 (with no-store) for ALL user agents (Googlebot, Chrome, curl)
 * whenever a product slug does not exist, while failing open on transient backend errors.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = /^\/products\/([^/]+)\/?$/.exec(pathname);
  if (!match) {
    return NextResponse.next();
  }

  const slug = match[1];
  try {
    const res = await fetch(
      `${SERVER_API_BASE}/api/v1/catalog/products/${encodeURIComponent(slug)}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (res.status === 404) {
      return NextResponse.rewrite(new URL("/404-product-not-found", request.url), {
        status: 404,
        headers: {
          "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    }
  } catch {
    // Fail open on transient upstream/cold-start errors so valid SKUs are never 404'd.
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/products/:slug"],
};
