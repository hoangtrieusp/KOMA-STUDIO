import "server-only";

import crypto from "node:crypto";
import type { NextRequest } from "next/server";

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
      detail: "Server JWT verification secret is not configured.",
    };
  }

  const token = extractToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      detail: "Cần đăng nhập quản trị (koma_access_token hoặc Bearer token) để thực hiện thao tác này.",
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
      detail: "Tài khoản không có quyền Admin/Store Manager để truy cập tài nguyên này.",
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
