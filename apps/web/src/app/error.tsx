"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Keep error reporting minimal without leaking internal stack details to UI.
    void error;
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-12 text-center">
      <div className="w-full rounded-2xl border border-neutral-200 bg-white p-8 shadow-xs">
        <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">
          KOMA STUDIO
        </p>
        <h1 className="mt-2 text-xl font-semibold text-neutral-900">
          Đã xảy ra sự cố tải trang
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Hệ thống gặp lỗi tạm thời khi xử lý yêu cầu của bạn. Vui lòng thử tải lại trang hoặc quay
          về trang chủ.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Thử lại
          </button>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-neutral-300 bg-white px-5 text-sm font-medium text-neutral-900 hover:bg-neutral-100"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}