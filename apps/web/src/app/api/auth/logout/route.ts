import { NextResponse } from "next/server";

const UPSTREAM_TIMEOUT_MS = 5_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

export async function POST(): Promise<NextResponse> {
  try {
    await fetch(`${getInternalApiBase()}/api/v1/auth/logout`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "X-Request-ID": crypto.randomUUID(),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    // Always clear first-party cookie even if upstream is sleeping or unreachable.
  }

  const response = NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  response.cookies.set({
    name: "koma_access_token",
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
