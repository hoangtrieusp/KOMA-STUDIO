import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Điều khoản sử dụng & Giao dịch",
  description:
    "Điều kiện giao dịch chung, vận chuyển, đồng kiểm, đổi trả 14 ngày và giải quyết khiếu nại tại KOMA STUDIO theo Luật TMĐT 122/2025/QH15.",
  alternates: { canonical: "/terms" },
  openGraph: {
    title: "Điều khoản sử dụng & Giao dịch | KOMA STUDIO",
    description:
      "Điều kiện giao dịch chung, vận chuyển, đồng kiểm, đổi trả 14 ngày và giải quyết khiếu nại tại KOMA STUDIO.",
    url: "/terms",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Điều khoản sử dụng & Giao dịch | KOMA STUDIO",
    description:
      "Điều kiện giao dịch chung, vận chuyển, đồng kiểm, đổi trả 14 ngày tại KOMA STUDIO.",
    images: ["/opengraph-image"],
  },
};

export default function TermsOfServicePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="border-b border-stone-200 pb-6">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Luật TMĐT 122/2025/QH15 · NĐ 248/2026/NĐ-CP · Luật 19/2023/QH15 · NĐ 444/2026/NĐ-CP
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Điều khoản sử dụng &amp; Giao dịch
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Cập nhật lần cuối: 26/12/2026 · Áp dụng cho toàn bộ giao dịch mua sắm trực tuyến và nhận
          hàng tại cửa hàng thuộc hệ thống KOMA STUDIO.
        </p>
      </header>

      <div className="mt-8 space-y-6 text-sm leading-relaxed text-stone-700">
        <section id="operator">
          <h2 className="text-base font-semibold text-stone-900">
            1. Thông tin đơn vị vận hành (Luật TMĐT 122/2025/QH15 &amp; NĐ 248/2026/NĐ-CP)
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <strong>Đơn vị vận hành:</strong> CÔNG TY TNHH THỜI TRANG KOMA STUDIO (Hệ thống mô
              phỏng thương mại điện tử đa kênh ECOM430984).
            </li>
            <li>
              <strong>Địa chỉ trụ sở:</strong> 245 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.
              Hồ Chí Minh.
            </li>
            <li>
              <strong>Hotline CSKH &amp; Tiếp nhận khiếu nại:</strong>{" "}
              <a href="tel:1900636899" className="font-medium text-stone-900 underline">
                1900 636 899
              </a>{" "}
              (08:30 – 21:30 hằng ngày) · Email:{" "}
              <a href="mailto:cskh@komastudio.vn" className="font-medium text-stone-900 underline">
                cskh@komastudio.vn
              </a>
              .
            </li>
          </ul>
        </section>

        <section id="payment">
          <h2 className="text-base font-semibold text-stone-900">
            2. Đặt hàng, giữ chỗ tồn kho &amp; thanh toán
          </h2>
          <p className="mt-2">
            Mọi giá trị đơn hàng được tính bằng Việt Nam Đồng (VND, số nguyên) do máy chủ tính toán
            trực tiếp. Khách hàng có thể lựa chọn thanh toán khi nhận hàng (COD) hoặc chuyển khoản
            VietQR qua cổng PayOS. Khi chọn VietQR, hệ thống giữ chỗ tồn kho trong thời hạn hiển thị
            trên màn hình thanh toán; nếu quá hạn, liên kết QR hết hiệu lực và tồn kho tự động hoàn
            trả.
          </p>
        </section>

        <section id="shipping">
          <h2 className="text-base font-semibold text-stone-900">
            3. Chính sách vận chuyển, giao nhận &amp; đồng kiểm (NĐ 248/2026/NĐ-CP)
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              <strong>Phí giao hàng:</strong> Miễn phí vận chuyển toàn quốc cho đơn hàng từ{" "}
              <strong>500.000 ₫</strong>; đơn dưới 500.000 ₫ áp dụng phí đồng giá{" "}
              <strong>30.000 ₫</strong>. Nhận hàng tại cửa hàng (BOPIS) miễn phí cho mọi giá trị
              đơn.
            </li>
            <li>
              <strong>Thời gian giao hàng dự kiến:</strong> Nội thành TP. Hồ Chí Minh &amp; Hà Nội
              từ 1–2 ngày làm việc; các tỉnh thành khác từ 2–4 ngày làm việc. Đơn nhận tại Chi nhánh
              Thủ Đức sẵn sàng trong vòng 2–4 giờ làm việc sau khi xác nhận.
            </li>
            <li>
              <strong>Quyền đồng kiểm khi nhận hàng:</strong> Khách hàng được kiểm tra ngoại quan
              kiện hàng, đối chiếu đúng mẫu mã, màu sắc, kích cỡ và số lượng trước khi ký nhận hoặc
              thanh toán COD (không áp dụng thử mặc trực tiếp với đồ lót/phụ kiện đã bóc niêm
              phong).
            </li>
          </ul>
        </section>

        <section id="returns">
          <h2 className="text-base font-semibold text-stone-900">
            4. Chính sách đổi trả 14 ngày &amp; hoàn tiền (Luật 19/2023/QH15 &amp; NĐ 248/2026/NĐ-CP)
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              <strong>Thời hạn đổi trả:</strong> Hỗ trợ đổi kích cỡ/màu sắc hoặc trả hàng hoàn tiền
              miễn phí trong vòng <strong>14 ngày</strong> kể từ ngày nhận hàng (qua bưu điện hoặc
              trực tiếp tại hệ thống cửa hàng KOMA STUDIO).
            </li>
            <li>
              <strong>Điều kiện sản phẩm:</strong> Còn nguyên tem mác, chưa qua giặt tẩy, chưa sửa
              chữa và không bị hư hỏng do tác động từ người sử dụng.
            </li>
            <li>
              <strong>Thời gian hoàn tiền:</strong> Sau khi kho hoặc chi nhánh xác nhận tình trạng
              hàng hoàn, tiền sẽ được hoàn về tài khoản ngân hàng của khách hàng trong vòng{" "}
              <strong>03 – 05 ngày làm việc</strong> (hoặc ngay lập tức đối với trường hợp hủy đơn
              trước khi giao).
            </li>
          </ul>
        </section>

        <section id="receipt">
          <h2 className="text-base font-semibold text-stone-900">
            5. Chứng từ điện tử nội bộ &amp; Hóa đơn GTGT (NĐ 70/2025/NĐ-CP &amp; NĐ 254/2026/NĐ-CP)
          </h2>
          <p className="mt-2">
            Sau khi thanh toán được xác thực, KOMA STUDIO phát hành biên lai điện tử PDF có chữ ký
            số HMAC-SHA256 và mã QR xác thực công khai tại{" "}
            <Link href="/verify" className="font-medium text-stone-900 underline">
              /verify
            </Link>
            . Biên lai này là <strong>chứng từ giao dịch điện tử nội bộ</strong>, không thay thế hóa
            đơn GTGT có mã của Cơ quan Thuế theo <strong>Nghị định 70/2025/NĐ-CP</strong> và{" "}
            <strong>Nghị định 254/2026/NĐ-CP</strong>.
          </p>
          <p className="mt-2">
            Trường hợp vận hành thương mại cần xuất hóa đơn điện tử hợp pháp, khách hàng vui lòng
            cung cấp mã số thuế doanh nghiệp hoặc số định danh cá nhân (CCCD) kèm mã đơn hàng qua{" "}
            <a href="mailto:cskh@komastudio.vn" className="font-medium text-stone-900 underline">
              cskh@komastudio.vn
            </a>{" "}
            trong ngày phát sinh giao dịch theo Điều 10 Nghị định 254/2026/NĐ-CP. Hệ thống cấu hình
            thuế suất linh hoạt, sẵn sàng chuyển đổi từ mức ưu đãi <strong>8%</strong> sang mức{" "}
            <strong>VAT 10%</strong> kể từ ngày <strong>01/01/2027</strong> theo quy định hiện hành.
          </p>
        </section>

        <section id="complaints">
          <h2 className="text-base font-semibold text-stone-900">
            6. Quy trình tiếp nhận &amp; giải quyết khiếu nại (Luật 19/2023/QH15, NĐ 330/2026 &amp; NĐ 444/2026/NĐ-CP)
          </h2>
          <p className="mt-2">
            Mọi phản ánh về chất lượng sản phẩm, giao nhận, thanh toán hoặc dịch vụ tại quầy được
            tiếp nhận qua hotline <strong>1900 636 899</strong> hoặc email{" "}
            <strong>cskh@komastudio.vn</strong>. KOMA STUDIO xác nhận tiếp nhận trong vòng{" "}
            <strong>24 giờ</strong> và phản hồi phương án giải quyết tối đa trong{" "}
            <strong>05 ngày làm việc</strong> theo{" "}
            <strong>Luật Bảo vệ quyền lợi người tiêu dùng 19/2023/QH15</strong>,{" "}
            <strong>Luật Thương mại điện tử 122/2025/QH15</strong> (hiệu lực 01/07/2026),{" "}
            <strong>Nghị định 248/2026/NĐ-CP</strong>,{" "}
            <strong>Nghị định 330/2026/NĐ-CP</strong> (chế tài an ninh mạng &amp; dữ liệu cá nhân)
            và <strong>Nghị định 444/2026/NĐ-CP</strong> (hiệu lực 01/02/2027). Dữ liệu giao dịch
            điện tử được lưu trữ tối thiểu 03 năm để phục vụ đối soát và giải quyết tranh chấp.
          </p>
        </section>

        <section id="promotions">
          <h2 className="text-base font-semibold text-stone-900">
            7. Mã giảm giá, khuyến mãi &amp; Tiếp thị liên kết
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              Mỗi đơn hàng áp dụng tối đa 01 mã giảm giá (không cộng dồn nhiều voucher) và tổng mức
              giảm không vượt quá 50% giá trị hàng hóa theo quy định khuyến mãi.
            </li>
            <li>
              Email bản tin quảng cáo tuân thủ Nghị định 91/2020/NĐ-CP (gắn nhãn [QC], tối đa 2
              email/tuần, hủy đăng ký 1 chạm).
            </li>
            <li>
              Hoa hồng cộng tác viên (Affiliate) tuân thủ hạn mức rút tối thiểu 200.000đ, xác minh
              danh tính và khấu trừ thuế TNCN 10% đối với khoản chi trả từ 2.000.000đ/lần theo quy
              định hiện hành.
            </li>
          </ul>
        </section>

        <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs text-stone-600">
          Tham khảo thêm{" "}
          <Link href="/privacy" className="font-semibold text-stone-900 underline">
            Chính sách Bảo vệ Dữ liệu Cá nhân (Luật 91/2025/QH15 &amp; NĐ 356/2025/NĐ-CP)
          </Link>
          .
        </div>
      </div>
    </main>
  );
}
