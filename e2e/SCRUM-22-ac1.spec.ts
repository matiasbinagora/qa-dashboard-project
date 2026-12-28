import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("[SCRUM-22] Keep Completed active after clearing a no-match search", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
  await page.goto("/");

  const completed = page.getByRole("button", { name: "Completed" });
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  const list = page.getByRole("list", { name: "Tasks" });

  await completed.click();
  await expect(completed).toHaveAttribute("aria-pressed", "true");
  await expect(list.getByRole("checkbox")).toHaveCount(2);

  await search.fill("no-such-daymark-task");
  await expect(page.getByRole("heading", { name: "No matching tasks" })).toBeVisible();
  await expect(list.getByRole("checkbox")).toHaveCount(0);

  await search.clear();
  await expect(completed).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Open" })).toHaveAttribute("aria-pressed", "false");
  await expect(list.getByRole("checkbox")).toHaveCount(2);
  await expect(list.getByRole("checkbox", { name: "Share weekly progress with the team", exact: true })).toBeVisible();
  await expect(list.getByRole("checkbox", { name: "Prepare the demo summary", exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Plan Friday’s team retrospective", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Review release notes", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Polish the onboarding copy", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Triage the bug backlog", exact: true })).toHaveCount(0);
});
