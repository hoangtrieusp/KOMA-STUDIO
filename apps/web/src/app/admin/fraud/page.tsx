import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { FraudQueue } from "./FraudQueue";

export const metadata: Metadata = {
  title: "Kiểm soát rủi ro & gian lận | KOMA STUDIO",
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
        <p className="text-xs font-medium uppercase tracking-widest text-stone-400">
          KOMA STUDIO · KIỂM SOÁT RỦI RO
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
          Kiểm soát rủi ro và gian lận
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Rà soát các dấu hiệu bất thường về đơn hàng, thanh toán, hoàn trả và mã giảm giá để xác nhận xử lý hoặc bỏ qua kèm ghi chú đối soát.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải cảnh báo rủi ro…</p>}>
        <FraudQueue canTriage={session.claims.role === "SUPER_ADMIN" || session.claims.role === "STORE_MANAGER"} />
      </Suspense>
    </main>
  );
}
