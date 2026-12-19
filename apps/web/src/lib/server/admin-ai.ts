import "server-only";

import { NextResponse } from "next/server";

const UPSTREAM_TIMEOUT_MS = 15_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

function getAdminSecret(): string {
  return (process.env.ADMIN_SECRET || "").trim();
}

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export async function proxyAdminAiJson(
  upstreamPath: string,
  method: "POST" | "PATCH",
  body: unknown,
  extraHeaders?: Record<string, string>,
): Promise<NextResponse> {
  const adminSecret = getAdminSecret();
  if (!adminSecret) {
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: "Server ADMIN_SECRET is not configured",
      },
      { status: 503 },
    );
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Admin-Secret": adminSecret,
    "X-Request-ID": crypto.randomUUID(),
    ...(extraHeaders ?? {}),
  };

  try {
    const upstream = await fetch(`${getInternalApiBase()}${upstreamPath}`, {
      method,
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const contentType = upstream.headers.get("content-type") || "";
    const data: unknown = contentType.includes("application/json")
      ? await upstream.json()
      : { code: "UPSTREAM_ERROR", message: await upstream.text() };

    const resHeaders = new Headers();
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter) {
      resHeaders.set("Retry-After", retryAfter);
    }

    return NextResponse.json(data, {
      status: upstream.status,
      headers: resHeaders,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: isTimeout
          ? "AI inference upstream timed out"
          : "AI inference upstream unavailable",
        retry_after_sec: 15,
      },
      { status: 503, headers: { "Retry-After": "15" } },
    );
  }
}
