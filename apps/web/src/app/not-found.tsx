import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Không tìm thấy trang",
  description: "Đường dẫn bạn truy cập không tồn tại hoặc sản phẩm đã được cập nhật tại KOMA STUDIO.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-12 text-center">
      <div className="w-full rounded-2xl border border-neutral-200 bg-white p-8 shadow-xs">
        <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">404</p>
        <h1 className="mt-2 text-xl font-semibold text-neutral-900">Không tìm thấy trang</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Đường dẫn bạn truy cập không tồn tại hoặc sản phẩm đã được cập nhật.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/products"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
          >
            Xem sản phẩm
          </Link>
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