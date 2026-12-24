import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = {
  title: "Đăng nhập | KOMA STUDIO",
  description: "Đăng nhập tài khoản khách hàng KOMA STUDIO để xem đơn hàng và hoá đơn điện tử.",
  robots: { index: false, follow: false },
};

export default function CustomerLoginPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12 sm:py-16">
      <Suspense fallback={<p className="text-center text-sm text-neutral-500">Đang tải…</p>}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
