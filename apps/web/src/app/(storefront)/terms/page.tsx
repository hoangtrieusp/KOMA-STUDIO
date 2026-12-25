import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Điều khoản sử dụng & Giao dịch",
  description:
    "Điều khoản đặt hàng, thanh toán VietQR/PayOS, giữ chỗ tồn kho, chứng từ điện tử theo NĐ 254/2026/NĐ-CP và quy định khuyến mãi tại KOMA STUDIO.",
  alternates: { canonical: "/terms" },
};

export default function TermsOfServicePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="border-b border-stone-200 pb-6">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Quy định giao dịch TMĐT · KOMA STUDIO
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Điều khoản sử dụng &amp; Giao dịch
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Cập nhật lần cuối: 26/12/2026 · Vui lòng đọc kỹ trước khi đặt hàng hoặc sử dụng ưu đãi.
        </p>
      </header>

      <div className="mt-8 space-y-6 text-sm leading-relaxed text-stone-700">
        <section>
          <h2 className="text-base font-semibold text-stone-900">
            1. Đặt hàng, giữ chỗ tồn kho &amp; thanh toán
          </h2>
          <p className="mt-2">
            Mọi giá trị đơn hàng được tính bằng Việt Nam Đồng (VND, số nguyên) do máy chủ tính toán
            trực tiếp. Khi chọn thanh toán chuyển khoản VietQR qua cổng PayOS, hệ thống giữ chỗ tồn
            kho trong thời hạn hiển thị trên màn hình thanh toán; nếu quá hạn, liên kết QR sẽ hết
            hiệu lực và tồn kho được tự động hoàn trả.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            2. Chứng từ điện tử nội bộ &amp; Hóa đơn GTGT
          </h2>
          <p className="mt-2">
            Sau khi thanh toán được xác thực, KOMA STUDIO phát hành biên lai điện tử PDF có chữ ký
            số HMAC-SHA256 và mã QR xác thực công khai tại{" "}
            <Link href="/verify" className="font-medium text-stone-900 underline">
              /verify
            </Link>
            . Biên lai này là <strong>chứng từ giao dịch điện tử nội bộ</strong>, không thay thế hóa
            đơn GTGT có mã của Cơ quan Thuế theo{" "}
            <strong>Nghị định 254/2026/NĐ-CP</strong>.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            3. Mã giảm giá, khuyến mãi &amp; Tiếp thị liên kết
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
            Chính sách Bảo vệ Dữ liệu Cá nhân (Luật 91/2025/QH15)
          </Link>
          .
        </div>
      </div>
    </main>
  );
}
