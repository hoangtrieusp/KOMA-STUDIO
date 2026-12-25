import type { Metadata } from "next";
import { Suspense } from "react";
import { ReceiptVerifyClient } from "./ReceiptVerifyClient";

export const metadata: Metadata = {
  title: "Xác thực chứng từ & hóa đơn điện tử",
  description:
    "Tra cứu và xác thực công khai chữ ký số HMAC-SHA256 trên chứng từ, hóa đơn điện tử của KOMA STUDIO mà không cần đăng nhập.",
  alternates: { canonical: "/verify" },
  openGraph: {
    title: "Xác thực chứng từ & hóa đơn điện tử | KOMA STUDIO",
    description:
      "Quét mã QR hoặc nhập mã đơn hàng để xác thực tính toàn vẹn chứng từ điện tử KOMA STUDIO.",
    url: "/verify",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
  },
};

export default function VerifyReceiptPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Xác thực chứng từ điện tử
        </h1>
        <p className="mt-1.5 text-sm text-stone-600">
          Quét mã QR trên hóa đơn PDF hoặc nhập mã đơn hàng để kiểm tra chữ ký điện tử toàn vẹn
          (HMAC-SHA256) công khai — không yêu cầu đăng nhập và không hiển thị dữ liệu cá nhân (PII).
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải công cụ xác thực…</p>}>
        <ReceiptVerifyClient />
      </Suspense>
    </main>
  );
}
