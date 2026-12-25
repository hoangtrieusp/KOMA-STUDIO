import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  FileSearch,
  Package,
  ShieldAlert,
  ShoppingBag,
  Store,
  Tag,
} from "lucide-react";
import { getServerAdminSession } from "@/lib/server/admin-session";

const ADMIN_GROUPS = [
  {
    heading: "Bán hàng và Vận hành",
    subtitle: "Xử lý đơn hàng, danh mục sản phẩm, tồn kho chi nhánh và đồng bộ sàn thương mại.",
    items: [
      {
        href: "/admin/orders",
        title: "Đơn hàng và Đổi trả",
        desc: "Xác nhận đơn COD, cập nhật giao vận, ký số hóa đơn và duyệt yêu cầu hoàn trả.",
        icon: ShoppingBag,
      },
      {
        href: "/admin/products",
        title: "Danh mục sản phẩm",
        desc: "Thêm mới, ẩn hiện sản phẩm, quản lý biến thể SKU và cập nhật giá bán, giá vốn.",
        icon: Package,
      },
      {
        href: "/admin/inventory",
        title: "Tồn kho đa chi nhánh",
        desc: "Theo dõi số lượng tồn khả dụng theo từng kho và xuất phiếu điều chuyển nội bộ.",
        icon: Boxes,
      },
      {
        href: "/admin/marketplace",
        title: "Sàn thương mại điện tử",
        desc: "Đối soát dòng tiền Shopee, TikTok Shop, xuất mẫu đăng sản phẩm và đồng bộ đơn hàng.",
        icon: Store,
      },
    ],
  },
  {
    heading: "Phân tích và Kiểm soát",
    subtitle: "Theo dõi doanh thu đa kênh, cảnh báo gian lận và kiểm soát chất lượng sản phẩm.",
    items: [
      {
        href: "/admin/analytics",
        title: "Báo cáo kinh doanh đa kênh",
        desc: "Doanh thu theo kênh bán, dự báo nhập hàng 28 ngày, phân tích tồn chậm và chuyển đổi.",
        icon: BarChart3,
      },
      {
        href: "/admin/fraud",
        title: "Kiểm soát rủi ro và gian lận",
        desc: "Xem chi tiết cảnh báo đơn hàng, thanh toán, mã giảm giá và ghi nhận kết luận xử lý.",
        icon: ShieldAlert,
      },
      {
        href: "/admin/qc",
        title: "Kiểm soát chất lượng sản phẩm",
        desc: "Theo dõi các mẫu hàng bị khách góp ý nhiều về kích cỡ, chất liệu để kịp thời điều chỉnh.",
        icon: ClipboardCheck,
      },
    ],
  },
  {
    heading: "Tăng trưởng và Hệ thống",
    subtitle: "Quản trị chương trình ưu đãi, đối tác tiếp thị và nhật ký kiểm toán bảo mật.",
    items: [
      {
        href: "/admin/marketing",
        title: "Khuyến mãi và Đối tác",
        desc: "Tạo mã giảm giá, quản lý đối tác tiếp thị liên kết và theo dõi chăm sóc sau mua.",
        icon: Tag,
      },
      {
        href: "/admin/audit",
        title: "Nhật ký kiểm toán",
        desc: "Tra cứu chuỗi sự kiện bất biến SHA-256 cho toàn bộ thao tác quan trọng trong hệ thống.",
        icon: FileSearch,
      },
    ],
  },
] as const;

export default async function AdminPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin");
  }

  return (
    <main className="min-h-screen bg-stone-50 px-4 py-8 text-stone-900 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="space-y-1.5 border-b border-stone-200 pb-5">
          <p className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
            KOMA STUDIO · Cổng quản trị
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Quản trị vận hành đa kênh
          </h1>
          <p className="text-sm text-stone-600">
            Chọn phân hệ nghiệp vụ bên dưới để xử lý đơn hàng, tồn kho, báo cáo và kiểm soát chất lượng.
          </p>
        </header>

        <div className="space-y-8">
          {ADMIN_GROUPS.map((group) => (
            <section key={group.heading} className="space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold text-stone-900">{group.heading}</h2>
                <p className="text-xs text-stone-500">{group.subtitle}</p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((card) => {
                  const Icon = card.icon;
                  return (
                    <Link
                      key={card.href}
                      href={card.href}
                      className="group flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-xs transition hover:border-stone-900 hover:shadow-md"
                    >
                      <div>
                        <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-stone-100 text-stone-800 transition-colors group-hover:bg-stone-900 group-hover:text-white">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <h3 className="mt-3.5 text-base font-semibold text-stone-900">
                          {card.title}
                        </h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
                          {card.desc}
                        </p>
                      </div>
                      <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-stone-900 group-hover:underline">
                        Truy cập
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
