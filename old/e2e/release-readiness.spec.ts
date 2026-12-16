import { test, expect } from "@playwright/test";

test("[SCRUM-2] release readiness dashboard shows the current story", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Account recovery" })).toBeVisible();
  await expect(page.getByText("AUTOMATION COVERAGE", { exact: true })).toBeVisible();
  await expect(page.getByText("Three agents, one trail")).toBeVisible();
});
