import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getServerAdminSession,
  resolveWarehouseScopeForToken,
} from "@/lib/server/admin-session";
import { AnalyticsShell } from "./_components/AnalyticsShell";

export const metadata: Metadata = {
  title: "Báo cáo quản trị | KOMA STUDIO",
  description:
    "Bảng điều khiển phân tích doanh thu đa kênh, tồn kho chậm luân chuyển, đánh giá khách hàng và cảnh báo vận hành.",
};

function AnalyticsPageSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-label="Đang tải bảng điều khiển phân tích"
    >
      <div className="h-12 w-72 animate-pulse rounded-xl bg-stone-200" />
      <div className="h-20 w-full animate-pulse rounded-2xl bg-stone-200/80" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-28 animate-pulse rounded-2xl bg-stone-200/80" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl bg-stone-200/80" />
    </div>
  );
}

export default async function AdminAnalyticsPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin/analytics");
  }

  const lockedWarehouseCode = await resolveWarehouseScopeForToken(
    session.token,
    session.claims.role,
  );

  return (
    <main className="min-h-screen bg-stone-50 text-stone-900">
      <Suspense fallback={<AnalyticsPageSkeleton />}>
        <AnalyticsShell lockedWarehouseCode={lockedWarehouseCode} />
      </Suspense>
    </main>
  );
}
