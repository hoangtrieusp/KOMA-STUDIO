import type { NextRequest } from "next/server";
import { proxyAnalyticsCsvExport } from "@/lib/analytics/csv-proxy";

export const maxDuration = 60;

export async function GET(request: NextRequest): Promise<Response> {
  return proxyAnalyticsCsvExport(request, "/export/transfers.csv");
}
