import { chromium } from "playwright";

const BASE_URL = (process.env.E2E_BASE_URL || "http://127.0.0.1:3005").replace(/\/+$/, "");

async function checkHorizontalOverflow(page) {
  return page.evaluate(() => {
    return Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
  });
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const pageErrors = [];
  const results = {};

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 1. Tab 1: Overview
    await page.goto(`${BASE_URL}/admin/analytics?tab=overview&start_date=2026-09-14&end_date=2026-12-12`, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await page.getByText("Cơ cấu doanh thu & lợi nhuận").waitFor({ timeout: 20_000 });
    const overviewText = await page.textContent("body");
    results.overview = {
      hasCm1Badge: Boolean(overviewText?.includes("Chưa trừ chi phí vận hành")),
      hasReconciled: Boolean(overviewText?.includes("Khớp ≤ 1 ₫")),
      hasAll4Channels:
        Boolean(overviewText?.includes("Website")) &&
        Boolean(overviewText?.includes("Bán tại cửa hàng")) &&
        Boolean(overviewText?.includes("Shopee")) &&
        Boolean(overviewText?.includes("TikTok Shop")),
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 2. Tab 2: Merchandising & Dead Stock cursor Load More
    await page.getByRole("button", { name: "Tồn kho & Hàng tồn chậm" }).click();
    const deadSection = page.locator("section", { hasText: /Danh sách hàng tồn chậm đọng vốn/i });
    await deadSection.waitFor({ timeout: 25_000 });
    await deadSection.locator("table tbody tr").first().waitFor({ timeout: 25_000 });
    const p1Rows = await deadSection.locator("table tbody tr").count();
    const loadMoreBtn = page.getByRole("button", { name: /Xem thêm hàng tồn chậm/i });
    let p2Rows = p1Rows;
    if (await loadMoreBtn.isVisible()) {
      await loadMoreBtn.click();
      await page.waitForFunction(
        (prev) => {
          const heading = Array.from(document.querySelectorAll("section")).find((s) =>
            /Danh sách hàng tồn chậm đọng vốn/i.test(s.textContent || ""),
          );
          return heading ? heading.querySelectorAll("table tbody tr").length > prev : false;
        },
        p1Rows,
        { timeout: 25_000 },
      );
      p2Rows = await deadSection.locator("table tbody tr").count();
    }
    const deadBody = (await page.textContent("body")) || "";
    results.merchandising = {
      p1Rows,
      p2Rows,
      hasSkuWarehouseLabel: /mặt hàng theo kho/i.test(deadBody),
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 3. Tab 3: Growth (Funnel & Affiliates)
    await page.getByRole("button", { name: "Tăng trưởng & Kênh" }).click();
    await page.getByText("Phễu chuyển đổi 4 bước").waitFor({ timeout: 20_000 });
    const growthBody = await page.textContent("body");
    results.growth = {
      hasFunnel: Boolean(growthBody?.includes("Xem sản phẩm")) && Boolean(growthBody?.includes("Hoàn tất đơn hàng")),
      hasAffiliates: Boolean(growthBody?.includes("Đối tác tiếp thị liên kết")),
      hasUtmTable: Boolean(growthBody?.includes("Hiệu quả theo nguồn truy cập")),
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 4. Tab 4: Risk & Ops
    await page.getByRole("button", { name: "Rủi ro & Vận hành" }).click();
    await page.getByText("Bộ nhớ máy chủ").waitFor({ timeout: 20_000 });
    const riskBody = await page.textContent("body");
    results.risk = {
      hasRssMeter: Boolean(riskBody?.includes("Bộ nhớ máy chủ")),
      hasAuditChain: Boolean(riskBody?.includes("Nhật ký hệ thống")),
      hasAlertsTable: Boolean(riskBody?.includes("Cảnh báo gian lận")),
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 5. Responsive check: 390px and 320px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    results.mobile390Overflow = await checkHorizontalOverflow(page);

    await page.setViewportSize({ width: 320, height: 740 });
    await page.waitForTimeout(200);
    results.reflow320Overflow = await checkHorizontalOverflow(page);

    // 6. Auth guard smoke (401 on protected routes)
    const authStatuses = await page.evaluate(async () => {
      const checks = [
        ["/api/admin/ai/absa/predict", "POST"],
        ["/api/admin/ai/fraud/score", "POST"],
        ["/api/analytics/export/po", "GET"],
        ["/api/analytics/export/transfers", "GET"],
        ["/api/revalidate", "POST"],
      ];
      const out = {};
      for (const [path, method] of checks) {
        const res = await fetch(path, { method });
        out[path] = res.status;
      }
      return out;
    });
    results.auth401 = authStatuses;

    const passed =
      results.overview.hasCm1Badge &&
      results.overview.hasReconciled &&
      results.overview.hasAll4Channels &&
      results.overview.overflow1440 === 0 &&
      results.merchandising.p1Rows >= 1 &&
      results.merchandising.p2Rows >= results.merchandising.p1Rows &&
      results.merchandising.overflow1440 === 0 &&
      results.growth.hasFunnel &&
      results.growth.hasAffiliates &&
      results.growth.overflow1440 === 0 &&
      results.risk.hasRssMeter &&
      results.risk.hasAuditChain &&
      results.risk.overflow1440 === 0 &&
      results.mobile390Overflow === 0 &&
      results.reflow320Overflow === 0 &&
      Object.values(authStatuses).every((s) => s === 401) &&
      consoleErrors.filter((e) => !e.includes("401")).length === 0 &&
      pageErrors.length === 0;

    console.log(JSON.stringify({ passed, results, pageErrors }, null, 2));
    if (!passed) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
