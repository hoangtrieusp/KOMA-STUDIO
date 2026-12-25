import type { Metadata } from "next";
import { Suspense } from "react";
import { NewsletterSignup } from "./NewsletterSignup";

export const metadata: Metadata = {
  title: "Ưu đãi & Bản tin | KOMA STUDIO",
  description:
    "Đăng ký nhận bản tin khuyến mãi, thông báo bộ sưu tập mới và quản lý tùy chọn nhận tin KOMA STUDIO.",
  alternates: { canonical: "/marketing" },
};

export default function MarketingPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Ưu đãi & Bản tin</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Nhận thông báo bộ sưu tập mới, mã giảm giá thành viên và chương trình ưu đãi sớm trước khi
          mở bán.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải…</p>}>
        <NewsletterSignup />
      </Suspense>
    </main>
  );
}
