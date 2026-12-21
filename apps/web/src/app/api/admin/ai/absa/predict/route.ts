import { NextRequest, NextResponse } from "next/server";
import { proxyAdminAiJson, requireAdminAiSession } from "@/lib/server/admin-ai";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = requireAdminAiSession(request);
  if (!auth.ok) {
    return auth.response;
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
  return proxyAdminAiJson(request, "/api/v1/ai/absa/predict", "POST", body);
}
