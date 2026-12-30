import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("[SCRUM-27] cancel or save an edit to a single task", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
  await page.goto("/");

  const search = page.getByRole("searchbox", { name: "Search tasks" });
  const open = page.getByRole("button", { name: "Open" });
  const list = page.getByRole("list", { name: "Tasks" });

  await open.click();
  await search.fill("team");
  await expect(open).toHaveAttribute("aria-pressed", "true");
  await expect(search).toHaveValue("team");
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  await expect(list.getByRole("checkbox", { name: "Plan Friday’s team retrospective", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Edit Plan Friday’s team retrospective" }).click();
  await expect(page.getByRole("dialog", { name: "Edit task" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(open).toHaveAttribute("aria-pressed", "true");
  await expect(search).toHaveValue("team");
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  await expect(list.getByRole("checkbox", { name: "Plan Friday’s team retrospective", exact: true })).toBeVisible();
});
