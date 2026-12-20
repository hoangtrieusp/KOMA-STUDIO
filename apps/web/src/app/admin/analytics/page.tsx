import { Suspense } from "react";
import type { Metadata } from "next";
import { AnalyticsShell } from "./_components/AnalyticsShell";

export const metadata: Metadata = {
  title: "Analytics & Vận hành | KOMA STUDIO Admin",
  description:
    "Bảng điều khiển phân tích doanh thu, thác lợi nhuận CM1, tồn kho chậm luân chuyển và xuất CSV an toàn.",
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

export default function AdminAnalyticsPage() {
  return (
    <main className="min-h-screen bg-stone-50 text-stone-900">
      <Suspense fallback={<AnalyticsPageSkeleton />}>
        <AnalyticsShell />
      </Suspense>
    </main>
  );
}
