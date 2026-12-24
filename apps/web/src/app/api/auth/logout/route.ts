import { type NextRequest, NextResponse } from "next/server";

const UPSTREAM_TIMEOUT_MS = 5_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const cookieHeader = request.headers.get("cookie");
  const token = request.cookies.get("koma_access_token")?.value?.trim();
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Request-ID": crypto.randomUUID(),
  };
  if (cookieHeader) headers.Cookie = cookieHeader;
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    await fetch(`${getInternalApiBase()}/api/v1/auth/logout`, {
      method: "POST",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    // Always clear first-party cookies even if upstream is sleeping or unreachable.
  }

  const response = NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  for (const name of ["koma_access_token", "koma_refresh_token"]) {
    response.cookies.set({
      name,
      value: "",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return response;
}
