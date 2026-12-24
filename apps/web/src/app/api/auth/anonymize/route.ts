import { type NextRequest, NextResponse } from "next/server";

const UPSTREAM_TIMEOUT_MS = 15_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

/**
 * PDPL right-to-erasure BFF: forwards the confirmed password to the backend,
 * which owns the anonymisation RPC. On success the session cookie is cleared.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const token = request.cookies.get("koma_access_token")?.value?.trim();
  if (!token) {
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Chưa đăng nhập." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_REQUEST", message: "Dữ liệu xác nhận không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const upstream = await fetch(`${getInternalApiBase()}/api/v1/auth/anonymize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "X-Request-ID": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const data: unknown = await upstream.json().catch(() => ({
      code: upstream.status === 401 ? "UNAUTHORIZED" : "UPSTREAM_ERROR",
      message: "Không thể xử lý yêu cầu ẩn danh hoá.",
    }));

    const response = NextResponse.json(data, {
      status: upstream.status,
      headers: NO_STORE_HEADERS,
    });
    if (upstream.ok) {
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
    }
    return response;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: isTimeout
          ? "Máy chủ phản hồi chậm, vui lòng thử lại."
          : "Không thể kết nối máy chủ.",
      },
      { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "15" } },
    );
  }
}
