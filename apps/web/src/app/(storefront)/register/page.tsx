import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "./RegisterForm";

export const metadata: Metadata = {
  title: "Đăng ký tài khoản | KOMA STUDIO",
  description: "Tạo tài khoản thành viên KOMA STUDIO.",
  robots: { index: false, follow: false },
};

export default function CustomerRegisterPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12 sm:py-16">
      <Suspense fallback={<p className="text-center text-sm text-neutral-500">Đang tải…</p>}>
        <RegisterForm />
      </Suspense>
    </main>
  );
}
