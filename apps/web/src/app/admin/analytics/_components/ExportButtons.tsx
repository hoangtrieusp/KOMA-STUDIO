"use client";

import { Download } from "lucide-react";
import { buildCsvExportHref } from "@/lib/analytics/client";
import type { AnalyticsQueryFilters } from "@/lib/analytics/contracts";

interface ExportButtonsProps {
  filters: AnalyticsQueryFilters;
}

export function ExportButtons({ filters }: ExportButtonsProps) {
  const poHref = buildCsvExportHref("po", {
    start_date: filters.start_date,
    end_date: filters.end_date,
    channel: filters.channel,
    warehouse_code: filters.warehouse_code,
    bom: true,
  });

  const transferHref = buildCsvExportHref("transfers", {
    start_date: filters.start_date,
    end_date: filters.end_date,
    channel: filters.channel,
    warehouse_code: filters.warehouse_code,
    bom: true,
  });

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Xuất báo cáo CSV">
      <a
        href={poHref}
        download
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Xuất PO CSV
      </a>
      <a
        href={transferHref}
        download
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Xuất điều chuyển CSV
      </a>
    </div>
  );
}
