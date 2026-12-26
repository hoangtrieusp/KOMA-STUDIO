import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KOMA STUDIO — Thời trang tối giản & Phụ kiện đa kênh",
    short_name: "KOMA STUDIO",
    description:
      "Hệ thống thương mại điện tử thời trang đa kênh KOMA STUDIO — freeship từ 500.000đ, đổi trả miễn phí 14 ngày, nhận tại cửa hàng và thanh toán VietQR/COD.",
    start_url: "/",
    display: "standalone",
    background_color: "#fafaf9",
    theme_color: "#111111",
    lang: "vi",
    icons: [
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
