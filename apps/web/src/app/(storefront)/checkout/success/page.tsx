import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckoutSuccessView } from "./SuccessView";

export const metadata: Metadata = {
  title: "Thanh toán thành công | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default function CheckoutSuccessPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-14">
      <Suspense fallback={<p className="text-center text-sm text-neutral-500">Đang xác nhận…</p>}>
        <CheckoutSuccessView />
      </Suspense>
    </main>
  );
}
