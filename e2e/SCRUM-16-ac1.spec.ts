import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("[SCRUM-16] Preserve accents when searching open tasks", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
  await page.goto("/");

  for (const title of ["REVISIÓN", "REVISION", "Revisión final"]) {
    await page.getByRole("button", { name: "New task" }).click();
    await page.getByLabel("Task title").fill(title);
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }

  await page.getByRole("checkbox", { name: "Revisión final" }).click();
  await page.getByRole("button", { name: "Open" }).click();
  await page.getByRole("searchbox", { name: "Search tasks" }).fill(" revisión ");

  const list = page.getByRole("list", { name: "Tasks" });
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  await expect(list.getByRole("checkbox", { name: "REVISIÓN", exact: true })).toBeVisible();
  await expect(page.getByText("REVISION", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Revisión final", { exact: true })).toHaveCount(0);
});
