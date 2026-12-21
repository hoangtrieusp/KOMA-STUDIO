import type { NextRequest } from "next/server";
import { proxyAnalyticsCsvExport } from "@/lib/analytics/csv-proxy";

export const maxDuration = 60;

export async function GET(request: NextRequest): Promise<Response> {
  const format = request.nextUrl.searchParams.get("format");
  return proxyAnalyticsCsvExport(
    request,
    format === "csv" ? "/export/transfers.csv" : "/export/transfers.xlsx",
  );
}
