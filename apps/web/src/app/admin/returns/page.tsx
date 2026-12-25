import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { ReturnsReviewClient } from "./ReturnsReviewClient";

export const metadata: Metadata = {
  title: "Quản lý đổi trả & hoàn tiền | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminReturnsPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/returns");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <p className="text-xs font-medium uppercase tracking-widest text-stone-400">
          KOMA STUDIO · HẬU MÃI & ĐỔI TRẢ
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
          Duyệt yêu cầu đổi trả & hoàn tiền
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Theo dõi, phê duyệt, từ chối hoặc hoàn tất các phiếu yêu cầu trả hàng/đổi hàng theo chi
          nhánh và tự động đồng bộ tồn kho khi hoàn tất.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải danh sách đổi trả…</p>}>
        <ReturnsReviewClient />
      </Suspense>
    </main>
  );
}
