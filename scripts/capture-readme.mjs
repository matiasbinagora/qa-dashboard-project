import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const screenshotDir = new URL("../docs/screenshots/", import.meta.url);
const dashboardPort = Number(process.env.DAYMARK_DASHBOARD_PORT ?? 4174);
if (!Number.isInteger(dashboardPort) || dashboardPort < 1024 || dashboardPort > 65535)
  throw Error("Invalid DAYMARK_DASHBOARD_PORT");
const dashboardUrl = `http://127.0.0.1:${dashboardPort}`;
const daymarkUrl = "http://127.0.0.1:3217";
const profiles = [
  { name: "desktop", viewport: { width: 1440, height: 1000 } },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const { name, ...device } of profiles) {
    const context = await browser.newContext({
      ...device, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", deviceScaleFactor: 1,
    });
    try {
      const config = await context.request.get(`${dashboardUrl}/api/config`);
      if (!config.ok() || (await config.json()).sample !== true)
        throw Error("Start the dashboard in --sample mode before capturing screenshots.");

      const page = await context.newPage();
      await page.goto(dashboardUrl);
      await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "SCRUM-22", exact: true }).first()).toBeVisible();
      await expect(page.getByRole("row", { name: /Test Author.*Completed/ })).toBeVisible();
      await capture(page, `dashboard-${name}.png`);

      await page.goto(daymarkUrl);
      await expect(page.getByRole("heading", { name: "My tasks" })).toBeVisible();
      await expect(page.getByRole("checkbox")).toHaveCount(6);
      await expect(page.getByText("4 open · 2 completed")).toBeVisible();
      await capture(page, `daymark-${name}.png`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

async function capture(page, filename) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: fileURLToPath(new URL(filename, screenshotDir)), fullPage: true, animations: "disabled",
  });
  console.log(`Captured docs/screenshots/${filename}`);
}
