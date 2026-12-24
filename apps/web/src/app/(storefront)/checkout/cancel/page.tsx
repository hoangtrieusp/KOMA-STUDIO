import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckoutCancelView } from "./CancelView";

export const metadata: Metadata = {
  title: "Đã huỷ thanh toán | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default function CheckoutCancelPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-14">
      <Suspense fallback={<p className="text-center text-sm text-neutral-500">Đang tải…</p>}>
        <CheckoutCancelView />
      </Suspense>
    </main>
  );
}
