"use client";

import { useState } from "react";
import { AlertCircle, Check, Copy, RotateCcw } from "lucide-react";
import type { ProblemDetails } from "@/lib/analytics/problem";

interface ProblemBannerProps {
  problem: ProblemDetails;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ProblemBanner({
  problem,
  onRetry,
  retryLabel = "Thử lại",
}: ProblemBannerProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(problem.request_id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <div
      role="alert"
      className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
          <div className="space-y-1 text-sm">
            <p className="font-semibold">
              {problem.title}
              {problem.status > 0 ? ` (HTTP ${problem.status})` : ""}
            </p>
            <p className="text-rose-800">
              {problem.code === "NETWORK_ERROR"
                ? "Không thể tải dữ liệu từ máy chủ lúc này. Vui lòng thử lại sau ít giây."
                : problem.detail}
            </p>
            <details className="pt-1 text-xs text-rose-700">
              <summary className="cursor-pointer select-none font-medium hover:underline">
                Chi tiết kỹ thuật
              </summary>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono">
                <span>mã lỗi: {problem.code}</span>
                <span>·</span>
                <span>mã truy vấn: {problem.request_id}</span>
                {problem.request_id && problem.request_id !== "n/a" ? (
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-rose-300 bg-white px-2 text-xs font-medium text-rose-800 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-900"
                    aria-label="Sao chép mã truy vấn"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    {copied ? "Đã chép" : "Chép"}
                  </button>
                ) : null}
              </div>
            </details>
          </div>
        </div>

        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 text-sm font-medium text-rose-900 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-900"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {retryLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
