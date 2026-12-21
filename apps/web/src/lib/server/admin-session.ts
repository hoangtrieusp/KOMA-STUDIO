import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { connection, type NextRequest } from "next/server";
import { type WarehouseCode, isWarehouseCode } from "@/lib/analytics/contracts";

const ALLOWED_ADMIN_ROLES = new Set(["SUPER_ADMIN", "STORE_MANAGER"]);

export interface AdminSessionClaims {
  sub: string;
  role: "SUPER_ADMIN" | "STORE_MANAGER";
  branch_id?: string | null;
}

export type AdminAuthResult =
  | { ok: true; claims: AdminSessionClaims | null; bypassedDev: boolean }
  | { ok: false; status: 401 | 403; code: string; detail: string };

function getEffectiveJwtSecret(): string {
  return (process.env.JWT_SECRET || process.env.ADMIN_SECRET || "").trim();
}

function extractToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies.get("koma_access_token")?.value?.trim();
  return cookieToken || null;
}

function verifyHs256Jwt(token: string, secret: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as {
      alg?: unknown;
    };
    if (header.alg !== "HS256") return null;

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const providedSig = Buffer.from(sigB64, "base64url");
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === "number" && payload.exp <= nowSec) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export interface VerifyAdminSessionOptions {
  /** Allow explicit opt-in dev bypass ONLY outside production (used by analytics CSV export). */
  allowDevBypass?: boolean;
}

/**
 * Verifies an admin session from Authorization Bearer or `koma_access_token` HttpOnly cookie.
 * Fail-closed (401/403) by default; allows explicit opt-in dev bypass ONLY when requested outside production.
 */
export function verifyAdminSession(
  req: NextRequest,
  options: VerifyAdminSessionOptions = {},
): AdminAuthResult {
  if (
    options.allowDevBypass !== false &&
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_DEV_ANALYTICS_EXPORT === "true"
  ) {
    return { ok: true, claims: null, bypassedDev: true };
  }

  const secret = getEffectiveJwtSecret();
  if (!secret) {
    return {
      ok: false,
      status: 401,
      code: "AUTH_NOT_CONFIGURED",
      detail: "Hệ thống chưa cấu hình khóa xác thực phiên quản trị.",
    };
  }

  const token = extractToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      detail: "Vui lòng đăng nhập tài khoản quản trị để thực hiện thao tác này.",
    };
  }

  const payload = verifyHs256Jwt(token, secret);
  if (!payload || payload.type !== "access" || typeof payload.sub !== "string" || !payload.sub) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_TOKEN",
      detail: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.",
    };
  }

  const role = typeof payload.role === "string" ? payload.role : "";
  if (!ALLOWED_ADMIN_ROLES.has(role)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      detail: "Tài khoản không có quyền Quản trị viên hoặc Quản lý cửa hàng để thực hiện thao tác này.",
    };
  }

  return {
    ok: true,
    claims: {
      sub: payload.sub,
      role: role as "SUPER_ADMIN" | "STORE_MANAGER",
      branch_id: typeof payload.branch_id === "string" ? payload.branch_id : null,
    },
    bypassedDev: false,
  };
}

export interface ServerAdminSession {
  claims: AdminSessionClaims;
  token: string;
}

/**
 * Verifies the `koma_access_token` cookie inside a Next.js Server Component.
 * Returns null if unauthenticated, expired, or not SUPER_ADMIN / STORE_MANAGER.
 */
export async function getServerAdminSession(): Promise<ServerAdminSession | null> {
  await connection();

  const secret = getEffectiveJwtSecret();
  if (!secret) return null;

  const cookieStore = await cookies();
  const token = cookieStore.get("koma_access_token")?.value?.trim();
  if (!token) return null;

  const payload = verifyHs256Jwt(token, secret);
  if (!payload || payload.type !== "access" || typeof payload.sub !== "string" || !payload.sub) {
    return null;
  }

  const role = typeof payload.role === "string" ? payload.role : "";
  if (!ALLOWED_ADMIN_ROLES.has(role)) {
    return null;
  }

  return {
    claims: {
      sub: payload.sub,
      role: role as "SUPER_ADMIN" | "STORE_MANAGER",
      branch_id: typeof payload.branch_id === "string" ? payload.branch_id : null,
    },
    token,
  };
}

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

/**
 * Resolves the locked warehouse_code for a STORE_MANAGER session via `/api/v1/auth/me`.
 * SUPER_ADMIN always receives `undefined` (full chain-wide visibility).
 */
export async function resolveWarehouseScopeForToken(
  token: string,
  role: "SUPER_ADMIN" | "STORE_MANAGER",
): Promise<WarehouseCode | undefined> {
  if (role === "SUPER_ADMIN") return undefined;

  try {
    const res = await fetch(`${getInternalApiBase()}/api/v1/auth/me`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return undefined;
    const data = (await res.json().catch(() => null)) as { warehouse_code?: unknown } | null;
    const code = typeof data?.warehouse_code === "string" ? data.warehouse_code : null;
    return isWarehouseCode(code) ? code : undefined;
  } catch {
    return undefined;
  }
}
