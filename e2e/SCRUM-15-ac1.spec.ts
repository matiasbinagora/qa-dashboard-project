import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("[SCRUM-15] Search for 1.2 returns only the exact title", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
  await page.goto("/");
  const list = page.getByRole("list", { name: "Tasks" });
  await expect(list.getByRole("checkbox")).toHaveCount(6);

  for (const title of ["Release 1.2", "Release 1x2", "Release 112"]) {
    await page.getByRole("button", { name: "New task" }).click();
    await page.getByLabel("Task title").fill(title);
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(list.getByRole("checkbox", { name: title, exact: true })).toBeVisible();
  }

  await page.getByRole("searchbox", { name: "Search tasks" }).fill("1.2");
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  await expect(list.getByRole("checkbox", { name: "Release 1.2", exact: true })).toBeVisible();
});
