import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { VoucherForm } from "./VoucherForm";
import { AffiliateForm } from "./AffiliateForm";
import { PostPurchaseLogPanel } from "./PostPurchaseLogPanel";

export const metadata: Metadata = {
  title: "Khuyến mãi & đối tác | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminMarketingPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/marketing");
  }
  if (session.claims.role !== "SUPER_ADMIN") {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-8">
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Chỉ Quản trị viên cấp cao mới tạo được voucher và đối tác affiliate.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Khuyến mãi & đối tác</h1>
        <p className="mt-1 text-sm text-stone-600">
          Tạo mã giảm giá và hồ sơ đối tác affiliate. Mọi thao tác được ghi vào audit hash-chain.
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <Suspense fallback={<p className="text-sm text-stone-500">Đang tải…</p>}>
          <VoucherForm />
        </Suspense>
        <Suspense fallback={<p className="text-sm text-stone-500">Đang tải…</p>}>
          <AffiliateForm />
        </Suspense>
      </div>
      <Suspense fallback={<p className="mt-6 text-sm text-stone-500">Đang tải nhật ký hậu mãi…</p>}>
        <PostPurchaseLogPanel />
      </Suspense>
    </main>
  );
}
