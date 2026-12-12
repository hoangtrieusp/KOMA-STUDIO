import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import AdminLoading from "./loading";

export const metadata: Metadata = {
  title: "KOMA Admin BI",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <Suspense fallback={<AdminLoading />}>{children}</Suspense>
    </div>
  );
}
