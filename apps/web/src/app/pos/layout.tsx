import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import PosLoading from "./loading";

export const metadata: Metadata = {
  title: "KOMA POS",
  robots: { index: false, follow: false },
};

export default function PosLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <Suspense fallback={<PosLoading />}>{children}</Suspense>
    </div>
  );
}
