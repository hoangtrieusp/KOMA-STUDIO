import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Chính sách Bảo vệ Dữ liệu Cá nhân",
  description:
    "Chính sách thu thập, lưu trữ, bảo vệ dữ liệu cá nhân và quyền chủ thể dữ liệu tại KOMA STUDIO theo Luật 91/2025/QH15 và NĐ 356/2025.",
  alternates: { canonical: "/privacy" },
  openGraph: {
    title: "Chính sách Bảo vệ Dữ liệu Cá nhân | KOMA STUDIO",
    description:
      "Chính sách thu thập, lưu trữ và bảo vệ dữ liệu cá nhân tại KOMA STUDIO theo Luật 91/2025/QH15.",
    url: "/privacy",
    type: "website",
    locale: "vi_VN",
    siteName: "KOMA STUDIO",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "KOMA STUDIO" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Chính sách Bảo vệ Dữ liệu Cá nhân | KOMA STUDIO",
    description:
      "Chính sách thu thập, lưu trữ và bảo vệ dữ liệu cá nhân tại KOMA STUDIO.",
    images: ["/opengraph-image"],
  },
};

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="border-b border-stone-200 pb-6">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Tuân thủ Luật 91/2025/QH15 · NĐ 356/2025 · Luật TMĐT 122/2025/QH15 &amp; Luật 19/2023/QH15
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
            1. Bên kiểm soát dữ liệu cá nhân &amp; đầu mối liên hệ
          </h2>
          <p className="mt-2">
            Đơn vị vận hành: <strong>CÔNG TY TNHH THỜI TRANG KOMA STUDIO</strong> (Trụ sở: 245 Võ
            Văn Ngân, P. Linh Chiểu, TP. Thủ Đức, TP. Hồ Chí Minh; Hotline: 1900 636 899). Mọi yêu
            cầu về quyền chủ thể dữ liệu có thể thực hiện tự động tại mục{" "}
            <Link href="/account" className="font-medium text-stone-900 underline">
              Tài khoản
            </Link>{" "}
            hoặc gửi đến đầu mối bảo vệ dữ liệu qua email{" "}
            <a href="mailto:privacy@komastudio.vn" className="font-mono text-xs underline">
              privacy@komastudio.vn
            </a>
            .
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
            3. Xử lý dữ liệu tự động &amp; AI gợi ý cá nhân hóa (Điều 10 NĐ 356/2025/NĐ-CP)
          </h2>
          <p className="mt-2">
            KOMA STUDIO sử dụng thuật toán gợi ý sản phẩm dựa trên danh mục đang xem và lịch sử tương
            tác phi nhạy cảm nhằm nâng cao trải nghiệm mua sắm; hệ thống{" "}
            <strong>không</strong> đưa ra quyết định tự động gây hệ quả pháp lý đối với khách hàng.
            Bạn có quyền từ chối (opt-out) nhận nội dung tiếp thị cá nhân hóa bất cứ lúc nào tại{" "}
            <Link href="/marketing" className="font-medium text-stone-900 underline">
              Ưu đãi &amp; Bản tin
            </Link>{" "}
            hoặc gửi yêu cầu tới{" "}
            <span className="font-mono text-xs">privacy@komastudio.vn</span>.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            4. Bên xử lý dữ liệu &amp; chuyển dữ liệu ra nước ngoài
          </h2>
          <p className="mt-2">
            Để vận hành đơn hàng, thanh toán và gửi email giao dịch, KOMA STUDIO sử dụng các đối tác
            hạ tầng theo nguyên tắc tối thiểu hóa dữ liệu: Supabase (cơ sở dữ liệu mã hóa TLS),
            PayOS / NAPAS 247 (khởi tạo mã thanh toán VietQR), Brevo (gửi email xác nhận đơn &amp;
            đặt lại mật khẩu), Vercel &amp; Render (máy chủ ứng dụng) và HuggingFace Space (trích
            xuất đặc trưng tìm kiếm hình ảnh phi định danh). Các hạ tầng đám mây có máy chủ đặt
            ngoài lãnh thổ Việt Nam (Singapore / Hoa Kỳ / EU); việc chuyển dữ liệu xuyên biên giới
            được kiểm soát bằng mã hóa truyền tải TLS 1.3, tối thiểu hóa PII và lập Hồ sơ đánh giá
            tác động chuyển dữ liệu cá nhân ra nước ngoài theo Luật 91/2025/QH15 và NĐ 356/2025/NĐ-CP.
            Chúng tôi không mua bán dữ liệu cá nhân dưới mọi hình thức.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-stone-900">
            5. Quyền của chủ thể dữ liệu, thời hạn phản hồi &amp; thông báo sự cố
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>
              <strong>Thời hạn phản hồi yêu cầu (NĐ 356/2025/NĐ-CP):</strong> KOMA STUDIO phản hồi
              và bắt đầu thực thi yêu cầu hợp lệ về quyền chủ thể dữ liệu trong vòng{" "}
              <strong>02 ngày làm việc</strong> kể từ khi tiếp nhận.
            </li>
            <li>
              <strong>Thông báo vi phạm dữ liệu cá nhân (Luật 91/2025/QH15):</strong> Trong trường
              hợp phát sinh sự cố an toàn dữ liệu, KOMA STUDIO thông báo cho cơ quan chuyên trách
              bảo vệ dữ liệu cá nhân và chủ thể dữ liệu bị ảnh hưởng trong vòng{" "}
              <strong>72 giờ</strong> kể từ khi phát hiện.
            </li>
            <li>
              <strong>Quyền xem, chỉnh sửa &amp; rút lại đồng ý:</strong> Cập nhật hồ sơ tại{" "}
              <Link href="/account" className="font-medium text-stone-900 underline">
                Tài khoản
              </Link>{" "}
              hoặc hủy đăng ký email quảng cáo 1 chạm tại{" "}
              <Link href="/marketing" className="font-medium text-stone-900 underline">
                Ưu đãi &amp; Bản tin
              </Link>
              .
            </li>
            <li>
              <strong>Quyền yêu cầu xóa / ẩn danh hóa dữ liệu:</strong> Thực hiện trực tiếp chức
              năng <em>Ẩn danh hóa tài khoản</em> trong mục Tài khoản (thu hồi toàn bộ phiên đăng
              nhập và ẩn danh PII, đồng thời bảo toàn số liệu kế toán phi định danh theo luật thuế
              và kế toán).
            </li>
          </ul>
        </section>

        <section id="cookies">
          <h2 className="text-base font-semibold text-stone-900">
            6. Quản lý Cookie &amp; Lưu trữ trình duyệt
          </h2>
          <p className="mt-2">
            KOMA STUDIO phân tách rõ hai nhóm cookie: (1) <strong>Cookie thiết yếu</strong> (luôn
            bật) để duy trì giỏ hàng, xác thực phiên đăng nhập (<code>HttpOnly; SameSite=Lax</code>)
            và chống giả mạo CSRF; (2) <strong>Cookie phân tích hiệu năng</strong> (mặc định tắt,
            chỉ kích hoạt khi khách hàng chủ động chọn đồng ý trên thanh tùy chọn Cookie). Bạn có
            thể xóa hoặc thay đổi lựa chọn bất kỳ lúc nào bằng cách xóa mục lưu trữ{" "}
            <code>koma_cookie_consent_v1</code> trên trình duyệt.
          </p>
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
