import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { AuditLogViewer } from "./AuditLogViewer";

export const metadata: Metadata = {
  title: "Lịch sử thao tác hệ thống | KOMA STUDIO",
  robots: { index: false, follow: false },
};

export default async function AdminAuditPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/audit");
  }
  if (session.claims.role !== "SUPER_ADMIN") {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-8">
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Chỉ Quản trị viên cấp cao mới có quyền xem lịch sử thao tác hệ thống.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <p className="text-xs font-medium uppercase tracking-widest text-stone-400">
          KOMA STUDIO · ĐỐI SOÁT HỆ THỐNG
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
          Lịch sử thao tác hệ thống
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Theo dõi toàn bộ thao tác quan trọng của quản trị viên trên đơn hàng, sản phẩm, khuyến mãi và kiểm soát rủi ro với trạng thái xác thực toàn vẹn.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải lịch sử thao tác…</p>}>
        <AuditLogViewer />
      </Suspense>
    </main>
  );
}
