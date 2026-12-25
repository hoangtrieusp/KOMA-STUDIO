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
        <p className="text-xs font-medium uppercase tracking-widest text-stone-400">
          KOMA STUDIO · VẬN HÀNH ĐƠN HÀNG
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
          Quản lý đơn hàng và đổi trả
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Xác nhận đơn COD, điều phối đóng gói, giao vận hoặc nhận tại cửa hàng (BOPIS), theo dõi hóa đơn điện tử và duyệt yêu cầu đổi trả theo SLA 48 giờ.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải danh sách đơn…</p>}>
        <OrdersManager />
      </Suspense>
    </main>
  );
}
