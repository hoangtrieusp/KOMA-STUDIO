import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AttributionCapture } from "@/components/storefront/AttributionCapture";
import { StorefrontHeader } from "@/components/storefront/StorefrontHeader";
import { CookieConsentBanner } from "@/components/shared/CookieConsentBanner";
import { buildOrganizationJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: {
    default: "KOMA STUDIO — Thời trang & Phụ kiện đa kênh",
    template: "%s | KOMA STUDIO",
  },
  description:
    "Mua sắm thời trang đa kênh KOMA STUDIO: bộ sưu tập mới, nhận hàng tại cửa hàng, thanh toán QR và COD.",
};

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  const organization = buildOrganizationJsonLd();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-koma-paper)] text-[var(--color-koma-ink)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-neutral-900 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Chuyển đến nội dung chính
      </a>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(organization) }}
      />
      <Suspense fallback={null}>
        <AttributionCapture />
      </Suspense>

      <Suspense
        fallback={
          <header className="sticky top-0 z-30 h-16 border-b border-neutral-200/80 bg-white/95" />
        }
      >
        <StorefrontHeader />
      </Suspense>

      <div id="main-content" className="flex-1">
        {children}
      </div>

      <CookieConsentBanner />

      <footer className="border-t border-neutral-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 text-sm sm:grid-cols-3">
          <div>
            <p className="font-semibold text-neutral-900">KOMA STUDIO</p>
            <p className="mt-1 text-xs leading-relaxed text-neutral-600">
              Đơn vị vận hành: <strong>CÔNG TY TNHH THỜI TRANG KOMA STUDIO</strong> (Hệ thống mô
              phỏng TMĐT đa kênh ECOM430984).
            </p>
            <ul className="mt-2 space-y-1 text-xs text-neutral-600">
              <li>Trụ sở: 245 Võ Văn Ngân, P. Linh Chiểu, TP. Thủ Đức, TP. Hồ Chí Minh</li>
              <li>
                Hotline CSKH &amp; Khiếu nại:{" "}
                <a href="tel:1900636899" className="font-medium text-neutral-900 hover:underline">
                  1900 636 899
                </a>{" "}
                (08:30 – 21:30)
              </li>
              <li>
                Email CSKH:{" "}
                <a
                  href="mailto:cskh@komastudio.vn"
                  className="font-medium text-neutral-900 hover:underline"
                >
                  cskh@komastudio.vn
                </a>
              </li>
              <li>
                Bảo vệ dữ liệu cá nhân:{" "}
                <a
                  href="mailto:privacy@komastudio.vn"
                  className="font-medium text-neutral-900 hover:underline"
                >
                  privacy@komastudio.vn
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-neutral-600 uppercase">
              Mua sắm
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-neutral-600">
              <li>
                <Link href="/products" className="hover:text-neutral-900 hover:underline">
                  Bộ sưu tập sản phẩm
                </Link>
              </li>
              <li>
                <Link href="/search" className="hover:text-neutral-900 hover:underline">
                  Tìm kiếm sản phẩm
                </Link>
              </li>
              <li>
                <Link href="/cam-nang" className="hover:text-neutral-900 hover:underline">
                  Cẩm nang phối đồ &amp; chất liệu
                </Link>
              </li>
              <li>
                <Link href="/stores" className="hover:text-neutral-900 hover:underline">
                  Hệ thống cửa hàng (TP.HCM &amp; Hà Nội)
                </Link>
              </li>
              <li>
                <Link href="/marketing" className="hover:text-neutral-900 hover:underline">
                  Ưu đãi và Bản tin
                </Link>
              </li>
              <li>
                <Link href="/cart" className="hover:text-neutral-900 hover:underline">
                  Giỏ hàng của bạn
                </Link>
              </li>
              <li>
                <Link href="/account" className="hover:text-neutral-900 hover:underline">
                  Tài khoản và Đơn hàng
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-neutral-600 uppercase">
              Chính sách &amp; Pháp lý (NĐ 52/85 · Luật 91/2025)
            </p>
            <p className="mt-2 text-xs text-neutral-600">
              Dữ liệu cá nhân được bảo vệ theo Luật 91/2025/QH15 &amp; NĐ 356/2025/NĐ-CP.
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-neutral-600">
              <li>
                <Link href="/terms#shipping" className="hover:text-neutral-900 hover:underline">
                  Chính sách giao nhận &amp; đồng kiểm
                </Link>
              </li>
              <li>
                <Link href="/terms#returns" className="hover:text-neutral-900 hover:underline">
                  Chính sách đổi trả 14 ngày &amp; hoàn tiền
                </Link>
              </li>
              <li>
                <Link href="/terms#complaints" className="hover:text-neutral-900 hover:underline">
                  Quy trình giải quyết khiếu nại
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-neutral-900 hover:underline">
                  Chính sách Bảo vệ dữ liệu cá nhân
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-neutral-900 hover:underline">
                  Điều khoản sử dụng &amp; Giao dịch
                </Link>
              </li>
              <li>
                <Link href="/verify" className="hover:text-neutral-900 hover:underline">
                  Xác thực chứng từ điện tử nội bộ
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}
