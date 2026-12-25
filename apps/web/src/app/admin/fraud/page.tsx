import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { FraudQueue } from "./FraudQueue";

export const metadata: Metadata = {
  title: "Duyệt cảnh báo gian lận | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminFraudPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/fraud");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Duyệt cảnh báo bất thường</h1>
        <p className="mt-1 text-sm text-stone-600">
          Kiểm tra các dấu hiệu bất thường về đơn hàng, hủy đơn và hoàn trả để xác nhận xử lý hoặc bỏ qua. Mọi thao tác đều được lưu nhật ký kiểm toán.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải cảnh báo…</p>}>
        <FraudQueue canTriage={session.claims.role === "SUPER_ADMIN" || session.claims.role === "STORE_MANAGER"} />
      </Suspense>
    </main>
  );
}
