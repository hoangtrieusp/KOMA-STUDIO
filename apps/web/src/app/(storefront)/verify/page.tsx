import type { Metadata } from "next";
import { Suspense } from "react";
import { ReceiptVerifyClient } from "./ReceiptVerifyClient";

export const metadata: Metadata = {
  title: "Xác thực chứng từ điện tử nội bộ",
  description:
    "Tra cứu và xác thực công khai chữ ký số HMAC-SHA256 trên biên lai điện tử nội bộ của KOMA STUDIO mà không cần đăng nhập.",
  alternates: { canonical: "/verify" },
  robots: { index: false, follow: false },
  openGraph: {
    title: "Xác thực chứng từ điện tử nội bộ | KOMA STUDIO",
    description:
      "Quét mã QR hoặc nhập mã đơn hàng để xác thực tính toàn vẹn biên lai điện tử nội bộ KOMA STUDIO.",
    url: "/verify",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
};

export default function VerifyReceiptPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Xác thực chứng từ điện tử nội bộ
        </h1>
        <p className="mt-1.5 text-sm text-stone-600">
          Quét mã QR trên biên lai PDF hoặc nhập mã đơn hàng để kiểm tra chữ ký điện tử toàn vẹn
          (HMAC-SHA256) công khai — không yêu cầu đăng nhập và không hiển thị dữ liệu cá nhân (PII).
        </p>
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
          <strong>Lưu ý pháp lý (Nghị định 254/2026/NĐ-CP):</strong> Công cụ này xác thực{" "}
          <em>biên lai giao dịch điện tử nội bộ</em> có chữ ký số HMAC-SHA256 do KOMA STUDIO phát
          hành, không thay thế hóa đơn GTGT có mã của Cơ quan Thuế. Trường hợp cần xuất hóa đơn điện
          tử hợp pháp, vui lòng gửi mã đơn hàng kèm mã số thuế doanh nghiệp hoặc số định danh cá
          nhân (CCCD) về{" "}
          <a href="mailto:cskh@komastudio.vn" className="font-semibold underline">
            cskh@komastudio.vn
          </a>{" "}
          trong ngày giao dịch.
        </div>
      </header>
      <Suspense fallback={<p className="text-sm text-stone-500">Đang tải công cụ xác thực…</p>}>
        <ReceiptVerifyClient />
      </Suspense>
    </main>
  );
}
