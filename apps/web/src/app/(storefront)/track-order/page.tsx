import type { Metadata } from "next";
import { Suspense } from "react";
import { TrackOrderClient } from "./TrackOrderClient";

export const metadata: Metadata = {
  title: "Tra cứu đơn hàng",
  description:
    "Tra cứu nhanh trạng thái xác thực thanh toán và chứng từ đơn hàng KOMA STUDIO bằng mã đơn hàng, không cần đăng nhập và không hiển thị dữ liệu cá nhân.",
  alternates: { canonical: "/track-order" },
};

export default function TrackOrderPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Tra cứu đơn hàng
        </h1>
        <p className="mt-1.5 text-sm text-stone-600">
          Nhập mã đơn hàng (ví dụ: <span className="font-mono">KM-2026-...</span>) để kiểm tra tình
          trạng thanh toán và thông tin kênh xử lý mà không cần đăng nhập. Để bảo vệ quyền riêng tư,
          trang này không hiển thị họ tên, số điện thoại hay địa chỉ giao hàng.
        </p>
      </header>

      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải công cụ tra cứu…</p>}>
        <TrackOrderClient />
      </Suspense>
    </main>
  );
}
