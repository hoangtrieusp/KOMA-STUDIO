import "server-only";

import type { NextRequest } from "next/server";
import {
  resolveWarehouseScopeForToken,
  verifyAdminSession,
} from "@/lib/server/admin-session";

const ALLOWED_PARAMS = new Set([
  "start_date",
  "end_date",
  "channel",
  "warehouse_code",
  "bom",
]);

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

export async function proxyAnalyticsCsvExport(
  req: NextRequest,
  upstreamPath:
    | "/export/po.csv"
    | "/export/transfers.csv"
    | "/export/po.xlsx"
    | "/export/transfers.xlsx",
): Promise<Response> {
  const auth = verifyAdminSession(req);
  if (!auth.ok) {
    return Response.json(
      {
        type: "about:blank",
        title: auth.status === 403 ? "Forbidden" : "Unauthorized",
        status: auth.status,
        detail: auth.detail,
        instance: req.nextUrl.pathname,
        code: auth.code,
        request_id: crypto.randomUUID(),
      },
      {
        status: auth.status,
        headers: {
          "Content-Type": "application/problem+json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }

  const adminSecret = getAdminSecret();
  if (!adminSecret) {
    return Response.json(
      {
        type: "about:blank",
        title: "Service Unavailable",
        status: 503,
        detail: "Server ADMIN_SECRET is not configured",
        instance: req.nextUrl.pathname,
        code: "BFF_ENV_MISSING",
        request_id: crypto.randomUUID(),
      },
      {
        status: 503,
        headers: {
          "Content-Type": "application/problem+json",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const upstreamUrl = new URL(`/api/v1/analytics${upstreamPath}`, getInternalApiBase());
  req.nextUrl.searchParams.forEach((value, key) => {
    if (ALLOWED_PARAMS.has(key) && value !== "") {
      upstreamUrl.searchParams.set(key, value);
    }
  });

  if (auth.claims?.role === "STORE_MANAGER") {
    const authHeader = req.headers.get("authorization");
    const token =
      authHeader && authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : req.cookies.get("koma_access_token")?.value?.trim() || "";
    if (token) {
      const lockedWarehouse = await resolveWarehouseScopeForToken(token, auth.claims.role);
      if (lockedWarehouse) {
        upstreamUrl.searchParams.set("warehouse_code", lockedWarehouse);
      }
    }
  }

  const requestId = crypto.randomUUID();
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl.toString(), {
      method: "GET",
      headers: {
        Accept:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv, application/problem+json",
        "X-Admin-Secret": adminSecret,
        "X-Request-ID": requestId,
      },
      cache: "no-store",
      signal: req.signal,
    });
  } catch {
    return Response.json(
      {
        type: "about:blank",
        title: "Bad Gateway",
        status: 502,
        detail: "Analytics CSV export upstream is unavailable",
        instance: req.nextUrl.pathname,
        code: "UPSTREAM_UNAVAILABLE",
        request_id: requestId,
      },
      {
        status: 502,
        headers: {
          "Content-Type": "application/problem+json",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (!upstream.ok) {
    const contentType = upstream.headers.get("content-type") ?? "application/problem+json";
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const headers = new Headers();
  headers.set("Content-Type", upstream.headers.get("content-type") ?? "text/csv; charset=utf-8");
  headers.set("Cache-Control", "private, no-store, max-age=0");
  headers.set("X-Content-Type-Options", "nosniff");
  const contentDisposition = upstream.headers.get("content-disposition");
  if (contentDisposition) {
    headers.set("Content-Disposition", contentDisposition);
  }

  return new Response(upstream.body, {
    status: 200,
    headers,
  });
}
