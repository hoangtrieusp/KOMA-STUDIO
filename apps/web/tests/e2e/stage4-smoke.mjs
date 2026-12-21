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

    // 0. Unauthenticated /admin/analytics MUST redirect to /admin/login
    await page.goto(`${BASE_URL}/admin/analytics`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await page.waitForURL("**/admin/login**", { timeout: 15_000 });
    results.authGate = {
      redirectedToLogin: page.url().includes("/admin/login"),
    };

    // 1. /admin/login: empty validation + wrong credentials (401)
    await page.goto(`${BASE_URL}/admin/login?next=/admin/analytics`, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await page.locator("#admin-email").waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Đăng nhập quản trị" }).click();
    await page.locator('form [role="alert"]').waitFor({ timeout: 10_000 });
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

    // 2. Unauthenticated API guards (/api/auth/me & /api/analytics/export/po -> 401)
    const unauthChecks = await page.evaluate(async () => {
      const me = await fetch("/api/auth/me");
      const po = await fetch("/api/analytics/export/po");
      return { meStatus: me.status, poStatus: po.status };
    });
    results.authMe401 = unauthChecks.meStatus;
    results.csvExport401 = { status: unauthChecks.poStatus };

    // 3. Login as SUPER_ADMIN -> verify OverviewTab, RevenueChart, RiskTab, responsive
    await page.fill("#admin-email", "admin@komastudio.vn");
    await page.fill("#admin-password", "123456");
    await Promise.all([
      page.waitForURL((u) => u.pathname === "/admin/analytics", { timeout: 20_000 }),
      page.getByRole("button", { name: "Đăng nhập quản trị" }).click(),
    ]);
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

    // 4. RiskTab visible when authenticated
    await page.getByRole("button", { name: "Cảnh báo" }).click();
    await page.getByText("Cảnh báo đơn hàng bất thường").waitFor({ timeout: 25_000 });
    results.riskTriage = {
      overflow1440: await checkHorizontalOverflow(page),
    };

    // 5. Responsive 390px & 320px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    results.mobile390Overflow = await checkHorizontalOverflow(page);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.waitForTimeout(200);
    results.reflow320Overflow = await checkHorizontalOverflow(page);

    // 6. STORE_MANAGER branch-scoped access check
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(async () => {
      await fetch("/api/auth/logout", { method: "POST" });
    });
    await page.goto(`${BASE_URL}/admin/login?next=/admin/analytics`, { waitUntil: "networkidle" });
    await page.fill("#admin-email", "staff.hcm-q1.1@komastudio.vn");
    await page.fill("#admin-password", "123456");
    await Promise.all([
      page.waitForURL((u) => u.pathname === "/admin/analytics", { timeout: 20_000 }),
      page.getByRole("button", { name: "Đăng nhập quản trị" }).click(),
    ]);
    await page.waitForLoadState("networkidle");
    const lockedBranchVisible = await page.getByText("Chi nhánh của bạn").isVisible();
    const lockedQ1Visible = await page.getByText("Cửa hàng Quận 1").first().isVisible();
    results.branchScope = { lockedBranchVisible, lockedQ1Visible };

    const passed =
      results.authGate.redirectedToLogin &&
      results.login.hasEmptyValidation &&
      results.login.badLoginStatus === 401 &&
      results.login.hasBadLoginAlert &&
      results.login.overflow1440 === 0 &&
      results.revenueChart.chartVisible &&
      results.revenueChart.overflow1440 === 0 &&
      results.csvExport401.status === 401 &&
      results.riskTriage.overflow1440 === 0 &&
      results.authMe401 === 401 &&
      results.mobile390Overflow === 0 &&
      results.reflow320Overflow === 0 &&
      results.branchScope.lockedBranchVisible &&
      results.branchScope.lockedQ1Visible &&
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
