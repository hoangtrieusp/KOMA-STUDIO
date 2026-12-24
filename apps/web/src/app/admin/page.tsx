import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";

const ADMIN_CARDS = [
  {
    href: "/admin/orders",
    title: "Đơn hàng & Đổi trả",
    desc: "Xác nhận đơn COD, cập nhật giao vận, ký số hoá đơn và duyệt yêu cầu hoàn trả.",
  },
  {
    href: "/admin/products",
    title: "Sản phẩm & Biến thể",
    desc: "Thêm/ẩn sản phẩm, tạo SKU/EAN-13 và điều chỉnh giá bán, giá vốn.",
  },
  {
    href: "/admin/marketplace",
    title: "Sàn TMĐT (Shopee & TikTok)",
    desc: "Đối soát dòng tiền Payout, xuất file đăng sản phẩm hàng loạt và nhập đơn Seller Center.",
  },
  {
    href: "/admin/analytics",
    title: "Báo cáo kinh doanh đa kênh",
    desc: "Doanh thu theo kênh và chi nhánh, dự báo nhập hàng 28 ngày và phễu chuyển đổi.",
  },
  {
    href: "/admin/inventory",
    title: "Tồn kho & Luân chuyển",
    desc: "Theo dõi tồn kho từng chi nhánh và xử lý điều chuyển giữa các kho.",
  },
  {
    href: "/admin/fraud",
    title: "Cảnh báo gian lận (AI)",
    desc: "Duyệt cảnh báo bất thường đơn hàng/POS và ghi nhận kết luận xác minh.",
  },
  {
    href: "/admin/qc",
    title: "Cảnh báo chất lượng (QC)",
    desc: "Theo dõi phản hồi tiêu cực theo khía cạnh sản phẩm từ phân tích đánh giá.",
  },
  {
    href: "/admin/marketing",
    title: "Khuyến mãi & Đối tác",
    desc: "Tạo mã giảm giá (voucher) và hồ sơ cộng tác viên Affiliate.",
  },
  {
    href: "/admin/audit",
    title: "Nhật ký kiểm toán",
    desc: "Tra cứu chuỗi sự kiện bất biến SHA-256 cho các thao tác quản trị.",
  },
] as const;

export default async function AdminPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin");
  }

  return (
    <main className="min-h-screen bg-stone-50 px-6 py-10 text-stone-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
            KOMA STUDIO · Cổng quản trị
          </p>
          <h1 className="text-2xl font-bold tracking-tight">Quản trị vận hành đa kênh</h1>
          <p className="text-sm text-stone-600">
            Trung tâm điều hành đơn hàng, sản phẩm, tồn kho, AI, khuyến mãi và kiểm toán hệ thống.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ADMIN_CARDS.map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="group rounded-2xl border border-stone-200 bg-white p-5 shadow-xs transition hover:border-stone-900 hover:shadow-md"
            >
              <h2 className="text-base font-semibold text-stone-900">{card.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{card.desc}</p>
              <span className="mt-4 inline-flex items-center text-xs font-medium text-stone-900 group-hover:underline">
                Mở module →
              </span>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
