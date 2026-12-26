import { NextResponse } from "next/server";
import { SERVER_API_BASE } from "@/lib/server-api-config";

export const maxDuration = 60;

/**
 * Dedicated warm-up route for Render Free cold-start wake-up.
 * Bypasses Next.js `rewrites()` 30s proxyTimeout by allowing up to 55s.
 */
export async function GET() {
  const startedAt = Date.now();
  try {
    const res = await fetch(`${SERVER_API_BASE}/healthz`, {
      cache: "no-store",
      signal: AbortSignal.timeout(55_000),
      headers: { Accept: "application/json" },
    });
    const latencyMs = Date.now() - startedAt;
    if (res.ok) {
      return NextResponse.json(
        { status: "ready", latency_ms: latencyMs },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { status: "warming", upstream_status: res.status, latency_ms: latencyMs },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "warming", latency_ms: Date.now() - startedAt },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
