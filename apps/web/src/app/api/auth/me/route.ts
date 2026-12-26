import { type NextRequest, NextResponse } from "next/server";

const UPSTREAM_TIMEOUT_MS = 10_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function getInternalApiBase(): string {
  return (
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const baseHeaders = { ...NO_STORE_HEADERS, "X-Request-ID": requestId };
  const isOptional = request.nextUrl.searchParams.get("optional") === "1";
  const incomingAuth = request.headers.get("authorization");
  const cookieToken = request.cookies.get("koma_access_token")?.value?.trim();
  const bearer = incomingAuth?.trim() || (cookieToken ? `Bearer ${cookieToken}` : "");

  if (!bearer) {
    if (isOptional) {
      return NextResponse.json(
        { authenticated: false, user: null },
        { status: 200, headers: baseHeaders },
      );
    }
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Chưa đăng nhập.", request_id: requestId },
      { status: 401, headers: baseHeaders },
    );
  }

  try {
    const upstream = await fetch(`${getInternalApiBase()}/api/v1/auth/me`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: bearer,
        "X-Request-ID": requestId,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (isOptional && upstream.status === 401) {
      return NextResponse.json(
        { authenticated: false, user: null },
        { status: 200, headers: baseHeaders },
      );
    }

    const data: unknown = await upstream.json().catch(() => ({
      code: upstream.status === 401 ? "UNAUTHORIZED" : "UPSTREAM_ERROR",
      message: "Không thể xác minh phiên đăng nhập.",
      request_id: requestId,
    }));

    return NextResponse.json(data, {
      status: upstream.status,
      headers: baseHeaders,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: isTimeout
          ? "Máy chủ xác thực phản hồi chậm, vui lòng thử lại."
          : "Không thể kết nối máy chủ xác thực.",
        request_id: requestId,
      },
      { status: 503, headers: { ...baseHeaders, "Retry-After": "15" } },
    );
  }
}
