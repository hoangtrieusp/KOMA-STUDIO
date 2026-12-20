import { NextRequest, NextResponse } from "next/server";
import { isValidUuid, proxyAdminAiJson } from "@/lib/server/admin-ai";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ alertId: string }> },
): Promise<NextResponse> {
  const { alertId } = await context.params;
  if (!isValidUuid(alertId)) {
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "Invalid alertId UUID format" },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "Invalid JSON payload" },
      { status: 400 },
    );
  }

  const reviewerId = request.headers.get("x-reviewer-id");
  const extraHeaders: Record<string, string> = {};
  if (reviewerId && isValidUuid(reviewerId)) {
    extraHeaders["X-Reviewer-Id"] = reviewerId;
  }

  return proxyAdminAiJson(
    `/api/v1/ai/fraud/alerts/${encodeURIComponent(alertId)}`,
    "PATCH",
    body,
    extraHeaders,
  );
}
