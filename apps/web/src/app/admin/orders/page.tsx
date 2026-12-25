import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { OrdersManager } from "./OrdersManager";

export const metadata: Metadata = {
  title: "Quản lý đơn hàng và đổi trả | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminOrdersPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/orders");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Quản lý đơn hàng và đổi trả</h1>
        <p className="mt-1 text-sm text-stone-600">
          Xác nhận đơn COD, cập nhật trạng thái giao vận, ký số hoá đơn và duyệt yêu cầu hoàn trả.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải danh sách đơn…</p>}>
        <OrdersManager />
      </Suspense>
    </main>
  );
}
