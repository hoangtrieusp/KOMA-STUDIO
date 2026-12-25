import type { Metadata } from "next";
import { PosAuthGuard } from "./PosAuthGuard";
import { PosTerminal } from "./PosTerminal";

export const metadata: Metadata = {
  title: "KOMA POS — Bán hàng tại quầy",
  robots: { index: false, follow: false },
};

export default function PosPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      <PosAuthGuard>
        <PosTerminal />
      </PosAuthGuard>
    </main>
  );
}
