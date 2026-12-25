import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "./ResetPasswordForm";

export const metadata: Metadata = {
  title: "Đặt lại mật khẩu",
  description: "Thiết lập mật khẩu mới cho tài khoản KOMA STUDIO qua liên kết xác thực dùng một lần.",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-12">
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải biểu mẫu…</p>}>
        <ResetPasswordForm />
      </Suspense>
    </main>
  );
}
