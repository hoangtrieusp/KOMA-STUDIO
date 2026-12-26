import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";
import { BackendWarmupBanner } from "@/components/shared/BackendWarmupBanner";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const beVietnam = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "KOMA STUDIO — Thời trang & Phụ kiện Omnichannel AI",
    template: "%s | KOMA STUDIO",
  },
  description:
    "Hệ thống thương mại điện tử đa kênh KOMA STUDIO — đồng bộ Web, POS tại quầy, Shopee & TikTok Shop tích hợp AI.",
  openGraph: {
    title: "KOMA STUDIO — Thời trang & Phụ kiện Omnichannel AI",
    description:
      "Hệ thống thương mại điện tử đa kênh KOMA STUDIO — đồng bộ Web, POS tại quầy, Shopee & TikTok Shop tích hợp AI.",
    url: SITE_URL,
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
  },
  twitter: {
    card: "summary_large_image",
    title: "KOMA STUDIO — Thời trang & Phụ kiện Omnichannel AI",
    description:
      "Thương hiệu thời trang & phụ kiện đa kênh KOMA STUDIO — đặt online, nhận tại cửa hàng, thanh toán VietQR & COD.",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const gaMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();
  const safeGaId = gaMeasurementId && /^G-[A-Z0-9]+$/i.test(gaMeasurementId) ? gaMeasurementId : null;
  return (
    <html lang="vi" className={beVietnam.className}>
      <head>
        {supabaseUrl ? <link rel="preconnect" href={supabaseUrl} crossOrigin="anonymous" /> : null}
      </head>
      <body>
        {children}
        <BackendWarmupBanner />
        {safeGaId ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${safeGaId}`}
              strategy="afterInteractive"
            />
            <Script id="ga4-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${safeGaId}',{send_page_view:false});`}
            </Script>
          </>
        ) : null}
      </body>
    </html>
  );
}
