import { ImageResponse } from "next/og";
import { SITE_HOST } from "@/lib/site-config";

export const alt = "KOMA STUDIO — Thời trang & Phụ kiện đa kênh";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #1c1917 0%, #292524 62%, #134e4a 100%)",
          color: "#fafaf9",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
            }}
          >
            <div
              style={{
                width: "16px",
                height: "16px",
                borderRadius: "9999px",
                background: "#14b8a6",
              }}
            />
            <span
              style={{
                fontSize: "24px",
                fontWeight: 700,
                letterSpacing: "0.22em",
              }}
            >
              KOMA STUDIO
            </span>
          </div>
          <span
            style={{
              fontSize: "18px",
              color: "#d6d3d1",
              border: "1px solid rgba(255,255,255,0.22)",
              borderRadius: "9999px",
              padding: "8px 20px",
            }}
          >
            OMNICHANNEL FASHION · VIETNAM
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: "62px",
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: "-0.02em",
              maxWidth: "960px",
            }}
          >
            Thời trang tối giản, chuẩn phong cách riêng.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#d6d3d1",
              maxWidth: "880px",
              lineHeight: 1.4,
            }}
          >
            Bộ sưu tập mới 2026 · Đồng bộ Web, Cửa hàng POS, Shopee & TikTok Shop · Miễn phí giao hàng đơn từ 500.000đ.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255,255,255,0.16)",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#a8a29e",
          }}
        >
          <span>{SITE_HOST}</span>
          <span style={{ color: "#5eead4" }}>VietQR · COD · Đổi trả 7 ngày</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
