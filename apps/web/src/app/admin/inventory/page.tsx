import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { InventoryBrowser } from "./InventoryBrowser";

export const metadata: Metadata = {
  title: "Quản lý tồn kho và điều chuyển | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminInventoryPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/inventory");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <p className="text-xs font-medium uppercase tracking-widest text-stone-400">
          KOMA STUDIO · TỒN KHO ĐA CHI NHÁNH
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
          Quản lý tồn kho và điều chuyển
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Theo dõi tồn thực, đang giữ chỗ và khả dụng theo từng chi nhánh, tạo và kiểm nhận phiếu điều chuyển nội bộ, cùng kiểm kê điều chỉnh tồn kho.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải tồn kho…</p>}>
        <InventoryBrowser />
      </Suspense>
    </main>
  );
}
