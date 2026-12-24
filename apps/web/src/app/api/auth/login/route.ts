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

interface LoginPayload {
  email?: unknown;
  password?: unknown;
}

interface UpstreamLoginSuccess {
  access_token: string;
  token_type?: string;
  expires_in: number;
  user: {
    user_id: string;
    email: string;
    role: string;
    branch_id?: string | null;
  };
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: LoginPayload;
  try {
    body = (await request.json()) as LoginPayload;
  } catch {
    return NextResponse.json(
      { code: "INVALID_REQUEST", message: "Dữ liệu đăng nhập không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !password) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", message: "Vui lòng nhập đầy đủ email và mật khẩu." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const upstream = await fetch(`${getInternalApiBase()}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Request-ID": crypto.randomUUID(),
      },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!upstream.ok) {
      if (upstream.status === 401) {
        return NextResponse.json(
          { code: "UNAUTHORIZED", message: "Email hoặc mật khẩu không chính xác." },
          { status: 401, headers: NO_STORE_HEADERS },
        );
      }
      if (upstream.status >= 500) {
        return NextResponse.json(
          {
            code: "SERVICE_UNAVAILABLE",
            message: "Máy chủ xác thực đang khởi động lại, vui lòng thử lại sau ít giây.",
          },
          { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "15" } },
        );
      }
      return NextResponse.json(
        { code: "LOGIN_FAILED", message: "Không thể đăng nhập lúc này." },
        { status: upstream.status, headers: NO_STORE_HEADERS },
      );
    }

    const data = (await upstream.json()) as UpstreamLoginSuccess;
    if (!data?.access_token || !data?.user) {
      return NextResponse.json(
        { code: "UPSTREAM_ERROR", message: "Phản hồi xác thực không hợp lệ." },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }

    const maxAge =
      typeof data.expires_in === "number" && data.expires_in > 0 ? Math.floor(data.expires_in) : 900;

    const response = NextResponse.json(
      {
        user: data.user,
        expires_in: maxAge,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );

    response.cookies.set({
      name: "koma_access_token",
      value: data.access_token,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge,
    });

    const upstreamCookies =
      typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
    for (const rawCookie of upstreamCookies) {
      if (rawCookie.startsWith("koma_refresh_token=")) {
        response.headers.append("set-cookie", rawCookie);
      }
    }

    return response;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: isTimeout
          ? "Máy chủ xác thực phản hồi chậm (cold start), vui lòng thử lại sau ít giây."
          : "Không thể kết nối máy chủ xác thực, vui lòng thử lại sau.",
        retry_after_sec: 15,
      },
      { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": "15" } },
    );
  }
}
