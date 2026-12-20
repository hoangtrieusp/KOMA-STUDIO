import { chromium } from "playwright";

const BASE_URL = (process.env.E2E_BASE_URL || "http://127.0.0.1:3005").replace(/\/+$/, "");

async function checkHorizontalOverflow(page) {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];
  const results = {};

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const apiTarget = process.env.E2E_API_URL;
    if (apiTarget) {
      await page.route("http://127.0.0.1:8000/**", async (route) => {
        const rewritten = route.request().url().replace("http://127.0.0.1:8000", apiTarget);
        const resp = await route.fetch({ url: rewritten });
        await route.fulfill({ response: resp });
      });
    }

    // 1. /admin/login: empty validation + wrong credentials (401)
    await page.goto(`${BASE_URL}/admin/login?next=/admin/analytics`, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Đăng nhập quản trị" }).click();
    const emptyAlert = await page.locator('form [role="alert"]').textContent();

    await page.fill("#admin-email", "nonexistent@koma.studio");
    await page.fill("#admin-password", "WrongPassword!123");
    const loginRespPromise = page.waitForResponse(
      (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
      { timeout: 20_000 },
    );
    await page.getByRole("button", { name: "Đăng nhập quản trị" }).click();
    const loginResp = await loginRespPromise;
    await page.locator('form [role="alert"]').waitFor({ timeout: 10_000 });
    const badLoginAlert = await page.locator('form [role="alert"]').textContent();
    results.login = {
      hasEmptyValidation: Boolean(emptyAlert?.includes("Vui lòng nhập đầy đủ")),
      badLoginStatus: loginResp.status(),
      hasBadLoginAlert: Boolean(badLoginAlert && badLoginAlert.length > 0),
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 2. OverviewTab: RevenueChart SVG + previous period toggle
    await page.goto(`${BASE_URL}/admin/analytics?tab=overview&start_date=2026-09-14&end_date=2026-12-12`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await page.getByText("Biểu đồ doanh thu theo ngày").waitFor({ timeout: 25_000 });
    const chartSvg = page.locator('svg[role="img"][aria-label="Biểu đồ đường doanh thu gộp theo ngày"]');
    const chartVisible = await chartSvg.isVisible();
    const prevToggle = page.getByRole("button", { name: "Kỳ trước" });
    const hasPrevToggle = await prevToggle.isVisible();
    if (hasPrevToggle) {
      await prevToggle.click();
      await prevToggle.click();
    }
    results.revenueChart = {
      chartVisible,
      hasPrevToggle,
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 3. ExportButtons: 401 inline alert with login link
    await page.getByRole("button", { name: "Xuất đề xuất nhập hàng" }).click();
    const exportAlert = page.locator('[role="alert"]', { hasText: /đăng nhập quản trị|Admin\/Store Manager/i }).first();
    await exportAlert.waitFor({ timeout: 10_000 });
    const exportLoginLink = exportAlert.getByRole("link", { name: "Đăng nhập quản trị" });
    results.csvExport401 = {
      hasAlert: await exportAlert.isVisible(),
      hasLoginLink: await exportLoginLink.isVisible(),
    };

    // 4. RiskTab: triage buttons + 401 inline alert when unauthenticated
    await page.getByRole("button", { name: "Rủi ro & Vận hành" }).click();
    await page.getByText("Cảnh báo gian lận & bất thường").waitFor({ timeout: 25_000 });
    const triageBtn = page.locator("table tbody tr button").first();
    const hasTriageBtn = await triageBtn.isVisible().catch(() => false);
    let triage401AlertVisible = false;
    let triage401LoginLink = false;
    if (hasTriageBtn) {
      await triageBtn.click();
      const riskAlert = page.locator("section", { hasText: "Cảnh báo gian lận" }).locator('[role="alert"]').first();
      await riskAlert.waitFor({ timeout: 10_000 });
      triage401AlertVisible = await riskAlert.isVisible();
      triage401LoginLink = await riskAlert.getByRole("link", { name: "Đăng nhập quản trị" }).isVisible();
    }
    results.riskTriage = {
      hasTriageBtn,
      triage401AlertVisible,
      triage401LoginLink,
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 5. /api/auth/me unauthenticated returns 401
    const meStatus = await page.evaluate(async () => {
      const r = await fetch("/api/auth/me");
      return r.status;
    });
    results.authMe401 = meStatus;

    // 6. Responsive 390px & 320px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    results.mobile390Overflow = await checkHorizontalOverflow(page);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.waitForTimeout(200);
    results.reflow320Overflow = await checkHorizontalOverflow(page);

    const passed =
      results.login.hasEmptyValidation &&
      results.login.badLoginStatus === 401 &&
      results.login.hasBadLoginAlert &&
      results.login.overflow1440 === 0 &&
      results.revenueChart.chartVisible &&
      results.revenueChart.overflow1440 === 0 &&
      results.csvExport401.hasAlert &&
      results.csvExport401.hasLoginLink &&
      results.riskTriage.overflow1440 === 0 &&
      (!results.riskTriage.hasTriageBtn ||
        (results.riskTriage.triage401AlertVisible && results.riskTriage.triage401LoginLink)) &&
      results.authMe401 === 401 &&
      results.mobile390Overflow === 0 &&
      results.reflow320Overflow === 0 &&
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
