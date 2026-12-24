import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("[SCRUM-18] Preserve search term when switching status filters", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
  await page.goto("/");

  const search = page.getByRole("searchbox", { name: "Search tasks" });
  const list = page.getByRole("list", { name: "Tasks" });

  await search.fill("team");
  await page.getByRole("button", { name: "Open" }).click();
  await expect(search).toHaveValue("team");
  await expect(list.getByRole("checkbox", { name: "Plan Friday’s team retrospective", exact: true })).toBeVisible();
  await expect(list.getByRole("checkbox")).toHaveCount(1);

  await page.getByRole("button", { name: "Completed" }).click();
  await expect(search).toHaveValue("team");
  await expect(list.getByRole("checkbox", { name: "Share weekly progress with the team", exact: true })).toBeVisible();
  await expect(list.getByRole("checkbox")).toHaveCount(1);
});
