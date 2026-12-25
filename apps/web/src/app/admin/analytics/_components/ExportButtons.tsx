"use client";

import Link from "next/link";
import { useState } from "react";
import { Download } from "lucide-react";
import { buildCsvExportHref } from "@/lib/analytics/client";
import type { AnalyticsQueryFilters } from "@/lib/analytics/contracts";

interface ExportButtonsProps {
  filters: AnalyticsQueryFilters;
  mode?: "all" | "po" | "transfers";
  compact?: boolean;
}

interface ExportFeedback {
  tone: "auth" | "error";
  message: string;
  showLoginLink?: boolean;
}

function parseFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) return fallback;
  const match = /filename="?([^";\n]+)"?/i.exec(contentDisposition);
  return match?.[1]?.trim() || fallback;
}

export function ExportButtons({ filters, mode = "all", compact = false }: ExportButtonsProps) {
  const [busyKind, setBusyKind] = useState<"po" | "transfers" | null>(null);
  const [feedback, setFeedback] = useState<ExportFeedback | null>(null);

  async function handleExport(kind: "po" | "transfers") {
    setFeedback(null);
    setBusyKind(kind);

    const href = buildCsvExportHref(kind, {
      start_date: filters.start_date,
      end_date: filters.end_date,
      channel: filters.channel,
      warehouse_code: filters.warehouse_code,
      bom: true,
    });

    try {
      const response = await fetch(href, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          detail?: string;
          message?: string;
        } | null;

        if (response.status === 401) {
          setFeedback({
            tone: "auth",
            message:
              body?.detail ||
              "Vui lòng đăng nhập tài khoản quản trị để tải báo cáo.",
            showLoginLink: true,
          });
          return;
        }
        if (response.status === 403) {
          setFeedback({
            tone: "auth",
            message:
              body?.detail ||
              "Tài khoản hiện tại không có quyền Quản trị viên hoặc Quản lý cửa hàng để tải báo cáo.",
          });
          return;
        }
        setFeedback({
          tone: "error",
          message:
            body?.detail ||
            body?.message ||
            "Không thể xuất báo cáo CSV lúc này. Vui lòng thử lại sau.",
        });
        return;
      }

      const blob = await response.blob();
      const filename = parseFilename(
        response.headers.get("content-disposition"),
        kind === "po" ? "koma-de-xuat-nhap-hang.xlsx" : "koma-phieu-dieu-chuyen.xlsx",
      );
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      setFeedback({
        tone: "error",
        message: "Lỗi kết nối khi tải báo cáo CSV. Vui lòng thử lại.",
      });
    } finally {
      setBusyKind(null);
    }
  }

  const showPo = mode === "all" || mode === "po";
  const showTransfers = mode === "all" || mode === "transfers";
  const btnClass = compact
    ? "inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:opacity-60"
    : "inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:opacity-60";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Xuất báo cáo">
        {showPo ? (
          <button
            type="button"
            disabled={busyKind !== null}
            onClick={() => void handleExport("po")}
            className={btnClass}
          >
            <Download className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
            {busyKind === "po" ? "Đang tải..." : "Xuất đề xuất nhập hàng"}
          </button>
        ) : null}
        {showTransfers ? (
          <button
            type="button"
            disabled={busyKind !== null}
            onClick={() => void handleExport("transfers")}
            className={btnClass}
          >
            <Download className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
            {busyKind === "transfers" ? "Đang tải..." : "Xuất phiếu điều chuyển"}
          </button>
        ) : null}
      </div>

      {feedback ? (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            feedback.tone === "auth"
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span>{feedback.message}</span>
          {feedback.showLoginLink ? (
            <Link
              href="/admin/login?next=/admin/analytics"
              className="font-semibold underline underline-offset-2 hover:text-amber-950"
            >
              Đăng nhập quản trị
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
