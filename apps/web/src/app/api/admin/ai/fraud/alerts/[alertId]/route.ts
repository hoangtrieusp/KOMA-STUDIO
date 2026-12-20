import { NextRequest, NextResponse } from "next/server";
import { isValidUuid, proxyAdminAiJson, requireAdminAiSession } from "@/lib/server/admin-ai";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ alertId: string }> },
): Promise<NextResponse> {
  const auth = requireAdminAiSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { alertId } = await context.params;
  if (!isValidUuid(alertId)) {
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "Invalid alertId UUID format" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "Invalid JSON payload" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const extraHeaders: Record<string, string> = {};
  if (auth.claims?.sub && isValidUuid(auth.claims.sub)) {
    extraHeaders["X-Reviewer-Id"] = auth.claims.sub;
  }

  return proxyAdminAiJson(
    request,
    `/api/v1/ai/fraud/alerts/${encodeURIComponent(alertId)}`,
    "PATCH",
    body,
    extraHeaders,
  );
}
