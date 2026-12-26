import "server-only";

import { type NextRequest, NextResponse } from "next/server";
import { type AdminSessionClaims, verifyAdminSession } from "@/lib/server/admin-session";
import { validateBffCsrf } from "@/lib/server/bff-csrf";

const UPSTREAM_TIMEOUT_MS = 15_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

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

export function requireAdminAiSession(
  request: NextRequest,
): { ok: true; claims: AdminSessionClaims | null } | { ok: false; response: NextResponse } {
  const csrfBlocked = validateBffCsrf(request, { mode: "mutation" });
  if (csrfBlocked) {
    return { ok: false, response: csrfBlocked };
  }

  const auth = verifyAdminSession(request, { allowDevBypass: false });
  if (!auth.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          type: "about:blank",
          title: auth.status === 403 ? "Forbidden" : "Unauthorized",
          status: auth.status,
          code: auth.code,
          detail: auth.detail,
        },
        {
          status: auth.status,
          headers: {
            "Content-Type": "application/problem+json",
            ...NO_STORE_HEADERS,
          },
        },
      ),
    };
  }
  return { ok: true, claims: auth.claims };
}

export async function proxyAdminAiJson(
  request: NextRequest,
  upstreamPath: string,
  method: "POST" | "PATCH",
  body: unknown,
  extraHeaders?: Record<string, string>,
): Promise<NextResponse> {
  const auth = requireAdminAiSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const adminSecret = getAdminSecret();
  if (!adminSecret) {
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: "Server ADMIN_SECRET is not configured",
      },
      { status: 503, headers: NO_STORE_HEADERS },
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
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)]);
    const upstream = await fetch(`${getInternalApiBase()}${upstreamPath}`, {
      method,
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    });

    const contentType = upstream.headers.get("content-type") || "";
    const data: unknown = contentType.includes("application/json")
      ? await upstream.json()
      : { code: "UPSTREAM_ERROR", message: await upstream.text() };

    const resHeaders = new Headers(NO_STORE_HEADERS);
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
      { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "15" } },
    );
  }
}
