import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { AdminTopBar } from "./_components/AdminTopBar";
import AdminLoading from "./loading";

export const metadata: Metadata = {
  title: "KOMA STUDIO · Quản trị kinh doanh",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <AdminTopBar />
      <Suspense fallback={<AdminLoading />}>{children}</Suspense>
    </div>
  );
}
