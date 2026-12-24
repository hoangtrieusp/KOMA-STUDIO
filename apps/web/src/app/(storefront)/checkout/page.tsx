import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckoutForm } from "./CheckoutForm";

export const metadata: Metadata = {
  title: "Thanh toán | KOMA STUDIO",
  description: "Hoàn tất đơn hàng: giao tận nơi, nhận tại cửa hàng (BOPIS), thanh toán COD hoặc QR payOS.",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Thanh toán</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải trang thanh toán…</p>}>
        <CheckoutForm />
      </Suspense>
    </main>
  );
}
