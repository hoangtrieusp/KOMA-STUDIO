import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccountPanel } from "./AccountPanel";

export const metadata: Metadata = {
  title: "Tài khoản của tôi | KOMA STUDIO",
  description: "Quản lý phiên đăng nhập, xem mã giới thiệu affiliate và yêu cầu ẩn danh hoá dữ liệu.",
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tài khoản của tôi</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Quản lý phiên đăng nhập và quyền dữ liệu cá nhân của bạn.
          </p>
        </div>
        <Link href="/" className="text-xs font-medium text-neutral-500 hover:text-neutral-900">
          ← Về trang chủ
        </Link>
      </header>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải tài khoản…</p>}>
        <AccountPanel />
      </Suspense>
    </main>
  );
}
