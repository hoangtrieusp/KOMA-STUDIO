import type { Metadata } from "next";
import { Suspense } from "react";
import { AffiliatePanel } from "./AffiliatePanel";

export const metadata: Metadata = {
  title: "Cộng tác viên | KOMA STUDIO",
  description: "Lấy link giới thiệu affiliate và theo dõi hoa hồng KOMA STUDIO.",
  robots: { index: false, follow: false },
};

export default function AffiliatePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Cộng tác viên (Affiliate)</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Chia sẻ link giới thiệu, theo dõi lượt đơn và hoa hồng nhận được (VND).
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-neutral-500">Đang tải dữ liệu…</p>}>
        <AffiliatePanel />
      </Suspense>
    </main>
  );
}
