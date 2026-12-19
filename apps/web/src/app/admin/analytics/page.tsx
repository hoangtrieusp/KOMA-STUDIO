import { Suspense } from "react";
import type { Metadata } from "next";
import AnalyticsDashboardClient from "./AnalyticsDashboardClient";

export const metadata: Metadata = {
  title: "Analytics & Vận hành | KOMA STUDIO Admin",
  description:
    "Bảng điều khiển phân tích doanh thu, phễu chuyển đổi, dự báo nhu cầu SKU 28 ngày và giám sát an toàn M4.",
};

function AnalyticsPageSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-label="Đang tải bảng điều khiển phân tích"
    >
      <div className="h-12 w-72 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-20 w-full animate-pulse rounded-2xl bg-zinc-200/80 dark:bg-zinc-900" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-32 animate-pulse rounded-2xl bg-zinc-200/80 dark:bg-zinc-900"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="h-80 animate-pulse rounded-2xl bg-zinc-200/80 xl:col-span-8 dark:bg-zinc-900" />
        <div className="h-80 animate-pulse rounded-2xl bg-zinc-200/80 xl:col-span-4 dark:bg-zinc-900" />
      </div>
    </div>
  );
}

export default function AdminAnalyticsPage() {
  return (
    <main className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <Suspense fallback={<AnalyticsPageSkeleton />}>
        <AnalyticsDashboardClient />
      </Suspense>
    </main>
  );
}
