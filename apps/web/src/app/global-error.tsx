"use client";

import Link from "next/link";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-[#fafaf9] text-[#111111] antialiased">
        <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 py-12 text-center">
          <div className="w-full rounded-2xl border border-neutral-200 bg-white p-8 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-700">
              Lỗi hệ thống
            </p>
            <h1 className="mt-2 text-xl font-semibold text-neutral-900">
              Đã xảy ra sự cố ngoài ý muốn
            </h1>
            <p className="mt-2 text-sm text-neutral-600">
              Trang tạm thời không thể hiển thị. Bạn có thể thử tải lại hoặc quay về trang chủ
              KOMA STUDIO.
            </p>
            {error?.digest ? (
              <p className="mt-3 font-mono text-xs text-neutral-400">
                Mã sự cố: {error.digest}
              </p>
            ) : null}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => reset()}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
              >
                Thử tải lại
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
      </body>
    </html>
  );
}
