import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("[SCRUM-20] Preserve repeated spaces in task search", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
  await page.goto("/");

  for (const title of ["Ship  release", "Ship release", "Other task"]) {
    await page.getByRole("button", { name: "New task" }).click();
    await page.getByLabel("Task title").fill(title);
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }

  await page.getByRole("button", { name: "Open" }).click();
  await page.getByRole("searchbox", { name: "Search tasks" }).fill(" SHIP  RELEASE ");

  const list = page.getByRole("list", { name: "Tasks" });
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  const title = await list.getByRole("checkbox").evaluate(box => box.closest("label")?.textContent);
  expect(title).toBe("Ship  release");
  await expect(page.getByRole("checkbox", { name: "Other task", exact: true })).toHaveCount(0);
});
