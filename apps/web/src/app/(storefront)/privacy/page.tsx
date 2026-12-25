import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Chính sách Bảo vệ Dữ liệu Cá nhân",
  description:
    "Công khai minh bạch hoạt động thu thập, xử lý, lưu trữ và bảo vệ dữ liệu cá nhân tại KOMA STUDIO theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và NĐ 356/2025/NĐ-CP.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="border-b border-stone-200 pb-6">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Tuân thủ Luật 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          Chính sách Bảo vệ Dữ liệu Cá nhân
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Cập nhật lần cuối: 26/12/2026 · Áp dụng cho website thương mại điện tử và hệ thống bán lẻ
          đa kênh KOMA STUDIO.
        </p>
      </header>

      <div className="mt-8 space-y-6 text-sm leading-relaxed text-stone-700">
        <section>
          <h2 className="text-base font-semibold text-stone-900">
            1. Bên kiểm soát dữ liệu cá nhân
          </h2>
          <p className="mt-2">
            Đơn vị vận hành: <strong>KOMA STUDIO</strong> (Hệ thống thời trang đa kênh tại TP. Hồ
            Chí Minh và Hà Nội). Mọi yêu cầu về quyền chủ thể dữ liệu có thể thực hiện tự động tại
            mục{" "}
            <Link href="/account" className="font-medium text-stone-900 underline">
              Tài khoản
            </Link>{" "}
            hoặc liên hệ bộ phận bảo vệ dữ liệu qua email{" "}
            <span className="font-mono text-xs">privacy@komastudio.vn</span>.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            2. Loại dữ liệu cá nhân được thu thập &amp; mục đích xử lý
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              <strong>Dữ liệu định danh &amp; tài khoản</strong>: họ tên, địa chỉ email, mật khẩu
              được băm một chiều bằng thuật toán Argon2id — dùng để xác thực phiên đăng nhập, khôi
              phục mật khẩu và quản lý đơn hàng.
            </li>
            <li>
              <strong>Dữ liệu giao nhận &amp; thanh toán</strong>: tên người nhận, số điện thoại,
              địa chỉ giao hàng hoặc chi nhánh nhận tại quầy (BOPIS), mã tham chiếu giao dịch
              PayOS/VietQR (không lưu số thẻ ngân hàng).
            </li>
            <li>
              <strong>Dữ liệu đồng ý &amp; tiếp thị</strong>: trạng thái đồng ý chủ động (chưa tích
              sẵn), địa chỉ IP đã băm ẩn danh theo dải mạng (HMAC-SHA256) nhằm lưu vết đồng ý tối
              thiểu 1 năm theo Luật 91/2025/QH15 và Nghị định 91/2020/NĐ-CP.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            3. Bên xử lý dữ liệu &amp; hạ tầng công nghệ
          </h2>
          <p className="mt-2">
            Để vận hành đơn hàng, thanh toán và gửi email giao dịch, KOMA STUDIO sử dụng các đối tác
            hạ tầng theo nguyên tắc tối thiểu hóa dữ liệu: Supabase (cơ sở dữ liệu mã hóa TLS),
            PayOS / NAPAS 247 (khởi tạo mã thanh toán VietQR), Brevo (gửi email xác nhận đơn &amp;
            đặt lại mật khẩu), Vercel &amp; Render (máy chủ ứng dụng). Chúng tôi không bán hoặc chia
            sẻ dữ liệu cá nhân cho bên thứ ba vì mục đích thương mại ngoài phạm vi đồng ý của bạn.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            4. Quyền của chủ thể dữ liệu
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              <strong>Quyền xem và chỉnh sửa</strong>: cập nhật họ tên và đổi mật khẩu bất cứ lúc
              nào trong trang{" "}
              <Link href="/account" className="font-medium text-stone-900 underline">
                Tài khoản
              </Link>
              .
            </li>
            <li>
              <strong>Quyền rút lại đồng ý tiếp thị</strong>: hủy đăng ký email quảng cáo 1 chạm
              tại trang{" "}
              <Link href="/marketing" className="font-medium text-stone-900 underline">
                Ưu đãi &amp; Bản tin
              </Link>{" "}
              hoặc cuối mỗi email [QC].
            </li>
            <li>
              <strong>Quyền yêu cầu xóa / ẩn danh hóa dữ liệu</strong>: thực hiện trực tiếp chức
              năng <em>Ẩn danh hóa tài khoản</em> trong mục Tài khoản (thu hồi toàn bộ phiên đăng
              nhập và ẩn danh PII trong khi vẫn bảo toàn số liệu kế toán phi định danh theo luật
              định).
            </li>
          </ul>
        </section>

        <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs text-stone-600">
          Xem thêm{" "}
          <Link href="/terms" className="font-semibold text-stone-900 underline">
            Điều khoản sử dụng &amp; Chính sách giao dịch
          </Link>{" "}
          hoặc{" "}
          <Link href="/verify" className="font-semibold text-stone-900 underline">
            Xác thực chứng từ điện tử nội bộ
          </Link>
          .
        </div>
      </div>
    </main>
  );
}
