/**
 * Editorial Hub-and-Spoke content catalog for KOMA STUDIO (/cam-nang).
 * Concise, helpful Vietnamese guides grounded in VN climate, fit & KOMA policies.
 */

export interface GuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface GuideFaq {
  question: string;
  answer: string;
}

export interface GuideCtaLink {
  label: string;
  href: string;
}

export interface EditorialGuide {
  slug: string;
  category: string;
  title: string;
  metaTitle: string;
  description: string;
  readTimeMinutes: number;
  updatedAt: string;
  summary: string;
  sections: GuideSection[];
  faqs: GuideFaq[];
  ctaLinks: GuideCtaLink[];
}

export const EDITORIAL_GUIDES: EditorialGuide[] = [
  {
    slug: "phoi-do-toi-gian",
    category: "Phối đồ tối giản",
    title: "Cẩm nang phối đồ tối giản đi làm (Capsule Wardrobe)",
    metaTitle: "Phối đồ tối giản đi làm — Capsule Wardrobe",
    description:
      "Cách xây dựng tủ đồ tối giản 7 món trung tính cho đi làm và di chuyển hằng ngày trong khí hậu nóng ẩm TP.HCM và Hà Nội.",
    readTimeMinutes: 5,
    updatedAt: "2026-12-26",
    summary:
      "Tập trung vào tỷ lệ phom dáng, bảng màu trung tính dễ ghép nối và khả năng chuyển đổi linh hoạt giữa môi trường máy lạnh và đường phố.",
    sections: [
      {
        heading: "1. Công thức 7 món dễ phối quanh năm",
        paragraphs: [
          "Một tủ đồ tối giản hiệu quả không cần nhiều màu sắc nổi bật. Ưu tiên 3 tông nền (đen, trắng ngà, xám than hoặc be) để hầu hết áo và quần đều ghép được với nhau mà không tốn thời gian chọn đồ mỗi sáng.",
        ],
        bullets: [
          "2 áo thun trơn định lượng dày vừa phải (mặc riêng hoặc lót trong sơ mi/áo khoác).",
          "2 áo sơ mi phom rộng thoáng khí cho ngày họp hoặc cần sự gọn gàng.",
          "2 quần ống suông hoặc kaki tối giản dễ di chuyển khi đi xe máy.",
          "1 áo khoác nhẹ chống gió/nắng dùng khi ra đường và trong phòng máy lạnh.",
        ],
      },
      {
        heading: "2. Quy tắc giữ tổng thể gọn mắt",
        paragraphs: [
          "Giữ tối đa 3 màu trên cùng một bộ trang phục và chọn một điểm nhấn duy nhất về tỷ lệ (ví dụ áo boxy đi cùng quần suông thẳng hoặc áo ôm gọn với quần rộng).",
        ],
      },
    ],
    faqs: [
      {
        question: "Người mới bắt đầu nên chọn màu nào trước?",
        answer:
          "Bắt đầu từ đen, trắng ngà và xám hoặc be nhạt vì 3 tông này phối chéo được với nhau và phù hợp cả đi học, đi làm lẫn đi cà phê.",
      },
      {
        question: "Phối đồ tối giản có bị nhàm chán không?",
        answer:
          "Đa dạng hóa bề mặt vải (linen rũ nhẹ, cotton đứng phom, kaki mờ) giúp bộ đồ cùng tông màu vẫn có chiều sâu thị giác.",
      },
    ],
    ctaLinks: [
      { label: "Xem bộ sưu tập sản phẩm", href: "/products" },
      { label: "Tìm nhanh bằng AI / từ khóa", href: "/search" },
      { label: "Chọn size chuẩn theo phom", href: "/cam-nang/huong-dan-chon-size" },
    ],
  },
  {
    slug: "chat-lieu-va-bao-quan",
    category: "Chất liệu & bảo quản",
    title: "Chọn chất liệu & bảo quản quần áo cho khí hậu Việt Nam",
    metaTitle: "Chất liệu & bảo quản trang phục bền phom",
    description:
      "So sánh thực tế cotton, linen và vải pha cho thời tiết nóng ẩm Việt Nam cùng cách giặt, phơi để hạn chế co rút và bạc màu.",
    readTimeMinutes: 4,
    updatedAt: "2026-12-26",
    summary:
      "Hiểu đặc tính sợi vải trước khi mua và giặt đúng cách giúp áo giữ phom cổ, bề mặt mịn và bền màu qua nhiều mùa.",
    sections: [
      {
        heading: "1. Đặc tính 3 nhóm vải phổ biến",
        paragraphs: [
          "Thời tiết TP.HCM nóng ẩm quanh năm còn Hà Nội có mùa giao mùa rõ rệt. Chọn vải theo tần suất di chuyển ngoài trời giúp mặc thoải mái hơn.",
        ],
        bullets: [
          "Cotton định lượng vừa–dày: thấm hút mồ hôi tốt, đứng phom vai, dễ mặc hằng ngày.",
          "Linen / Linen pha: thoáng khí cao, ít bám người khi trời nóng; chấp nhận độ nhăn tự nhiên nhẹ.",
          "Vải pha dệt thoi (quần tây, áo khoác nhẹ): ít nhăn, giữ nếp tốt khi ngồi văn phòng cả ngày.",
        ],
      },
      {
        heading: "2. 4 thói quen giặt phơi giúp bền phom",
        paragraphs: [
          "Phần lớn tình trạng xù lông, xoắn sườn hoặc gião cổ áo đến từ nhiệt độ nước quá cao và sấy mạnh.",
        ],
        bullets: [
          "Lộn trái áo quần trước khi giặt và tách nhóm màu sáng/tối.",
          "Giặt nước mát (dưới 30°C), hạn chế dùng chất tẩy mạnh cho vải sẫm màu.",
          "Phơi ngang hoặc dùng móc vai bản rộng ở nơi thoáng gió, tránh nắng gắt trực tiếp.",
          "Không kéo dãn cổ áo khi vừa vắt xong; ủi hơi nhẹ mặt trái nếu cần.",
        ],
      },
    ],
    faqs: [
      {
        question: "Vải cotton có bị co sau lần giặt đầu không?",
        answer:
          "Vải sợi tự nhiên có thể co nhẹ nếu giặt nước nóng hoặc sấy nhiệt cao; giặt nước mát và phơi tự nhiên sẽ giữ sát số đo ban đầu hơn.",
      },
    ],
    ctaLinks: [
      { label: "Khám phá danh mục áo & quần", href: "/products" },
      { label: "Chính sách đổi trả 14 ngày", href: "/terms#returns" },
    ],
  },
  {
    slug: "huong-dan-chon-size",
    category: "Chọn size & phom dáng",
    title: "Hướng dẫn chọn size chuẩn theo phom dáng & chiều cao",
    metaTitle: "Hướng dẫn chọn size quần áo chuẩn phom",
    description:
      "Cách đo vai, ngực, eo, dài áo bằng thước dây tại nhà và mẹo chọn size cho phom regular, relaxed hoặc boxy.",
    readTimeMinutes: 4,
    updatedAt: "2026-12-26",
    summary:
      "Chọn size theo số đo thực tế của chiếc áo bạn đang mặc vừa vặn sẽ chính xác hơn chỉ nhìn cân nặng.",
    sections: [
      {
        heading: "1. 3 số đo nhanh đáng kiểm tra nhất",
        paragraphs: [
          "Trải phẳng một chiếc áo/quần bạn mặc thấy thoải mái nhất và đo trực tiếp bằng thước dây:",
        ],
        bullets: [
          "Với áo: rộng ngực (dưới nách 2 cm), rộng vai và dài áo từ vai đến gấu.",
          "Với quần: vòng eo phẳng, vòng mông/đùi và dài quần từ cạp xuống gấu.",
          "Nếu nằm giữa 2 size: thích gọn gàng chọn size nhỏ hơn; thích mặc thoải mái/layering chọn size lớn hơn.",
        ],
      },
      {
        heading: "2. Lưu ý khi chọn phom rộng (relaxed / boxy)",
        paragraphs: [
          "Các thiết kế phom rộng đã có sẵn độ dư ở ngực và vai. Bạn không cần tự tăng thêm 1–2 size nếu chỉ muốn mặc đúng dáng thiết kế.",
        ],
      },
    ],
    faqs: [
      {
        question: "Mua nhầm size có được đổi trả không?",
        answer:
          "KOMA STUDIO hỗ trợ đổi trả miễn phí trong vòng 14 ngày (trực tuyến hoặc tại chi nhánh TP.HCM & Hà Nội) với sản phẩm còn nguyên tem mác.",
      },
    ],
    ctaLinks: [
      { label: "Xem hệ thống cửa hàng thử đồ", href: "/stores" },
      { label: "Xem chính sách đổi trả 14 ngày", href: "/terms#returns" },
      { label: "Chọn sản phẩm ngay", href: "/products" },
    ],
  },
  {
    slug: "chon-mua-ben-vung",
    category: "Hướng dẫn chọn mua",
    title: "Tiêu chí chọn mua trang phục cơ bản dùng bền nhiều năm",
    metaTitle: "Tiêu chí chọn mua quần áo cơ bản bền đẹp",
    description:
      "Danh sách kiểm tra đường may, bo cổ, chất vải và chính sách hậu mãi giúp tối ưu chi phí trên mỗi lần mặc.",
    readTimeMinutes: 3,
    updatedAt: "2026-12-26",
    summary:
      "Đánh giá giá trị thực qua chi phí trên mỗi lần mặc (cost-per-wear) thay vì chỉ nhìn mức giá niêm yết ban đầu.",
    sections: [
      {
        heading: "1. 4 chi tiết nhỏ báo hiệu độ bền của món đồ",
        paragraphs: [
          "Trước khi quyết định mua một sản phẩm mặc thường xuyên, hãy kiểm tra nhanh các vị trí chịu lực nhiều nhất:",
        ],
        bullets: [
          "Bo cổ áo thun: đàn hồi tốt, đường may vai gia cố gọn không bị xoắn.",
          "Đường chỉ sườn & lai áo: mũi chỉ đều, không xổ chỉ hoặc cộm khi chạm tay.",
          "Khóa kéo, cúc và lót túi: thao tác trơn tru, chắc tay khi đóng mở nhiều lần.",
          "Chính sách sau mua: rõ ràng về đổi trả, phí vận chuyển và kênh CSKH.",
        ],
      },
      {
        heading: "2. Chính sách mua sắm tại KOMA STUDIO",
        paragraphs: [
          "Đơn hàng từ 500.000đ được miễn phí vận chuyển toàn quốc (đơn dưới 500.000đ phí đồng giá 30.000đ), đổi trả miễn phí trong 14 ngày và hỗ trợ thanh toán VietQR hoặc COD.",
        ],
      },
    ],
    faqs: [
      {
        question: "Đơn hàng giao trong bao lâu?",
        answer:
          "Dự kiến 1–4 ngày làm việc toàn quốc; khách hàng tại Thủ Đức có thể chọn nhận nhanh tại cửa hàng.",
      },
    ],
    ctaLinks: [
      { label: "Tra cứu đơn hàng đã đặt", href: "/track-order" },
      { label: "Xem toàn bộ sản phẩm", href: "/products" },
    ],
  },
];

export function getGuideBySlug(slug: string): EditorialGuide | undefined {
  return EDITORIAL_GUIDES.find((g) => g.slug === slug);
}
