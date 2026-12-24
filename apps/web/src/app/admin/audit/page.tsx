import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { AuditLogViewer } from "./AuditLogViewer";

export const metadata: Metadata = {
  title: "Nhật ký kiểm toán | KOMA STUDIO",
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
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Chỉ Quản trị viên cấp cao mới xem được nhật ký kiểm toán chuỗi băm.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Nhật ký kiểm toán (Audit Log)</h1>
        <p className="mt-1 text-sm text-stone-600">
          Lịch sử thao tác nhạy cảm bất biến được liên kết theo chuỗi băm SHA-256.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải nhật ký…</p>}>
        <AuditLogViewer />
      </Suspense>
    </main>
  );
}
