import type { Metadata } from "next";
import { Suspense } from "react";
import { CartView } from "./CartView";

export const metadata: Metadata = {
  title: "Giỏ hàng | KOMA STUDIO",
  description: "Xem lại sản phẩm đã chọn và tiến hành thanh toán.",
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Giỏ hàng</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải giỏ hàng…</p>}>
        <CartView />
      </Suspense>
    </main>
  );
}
