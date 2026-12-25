import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { MarketingWorkspace } from "./MarketingWorkspace";

export const metadata: Metadata = {
  title: "Khuyến mãi và hậu mãi | KOMA STUDIO",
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
          Chỉ Quản trị viên cấp cao mới có quyền quản lý mã giảm giá, đối tác tiếp thị và hậu mãi.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Khuyến mãi và hậu mãi</h1>
        <p className="mt-1 text-sm text-stone-600">
          Quản lý mã giảm giá, cộng tác viên tiếp thị và gửi thông báo chăm sóc khách hàng sau mua.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải…</p>}>
        <MarketingWorkspace />
      </Suspense>
    </main>
  );
}
