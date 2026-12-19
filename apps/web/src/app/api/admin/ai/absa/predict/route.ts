import { NextRequest, NextResponse } from "next/server";
import { proxyAdminAiJson } from "@/lib/server/admin-ai";

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "Invalid JSON payload" },
      { status: 400 },
    );
  }
  return proxyAdminAiJson("/api/v1/ai/absa/predict", "POST", body);
}
