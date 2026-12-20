import type { NextRequest } from "next/server";
import { proxyAnalyticsCsvExport } from "@/lib/analytics/csv-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest): Promise<Response> {
  return proxyAnalyticsCsvExport(request, "/export/transfers.csv");
}
