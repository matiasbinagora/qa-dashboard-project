import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const first = "Review the new dashboard designs";

test.beforeEach(async ({page}) => {
  execFileSync(process.execPath, ["scripts/reset.mjs","test"]);
  await page.goto("/");
  await expect(page.getByRole("checkbox")).toHaveCount(6);
});

test("[SCRUM-10] [F01] reject blank titles and save one task across reloads", async ({page}) => {
  await page.getByRole("button",{name:"New task"}).click();
  const title = page.getByLabel("Task title");
  await title.fill("   ");
  await page.getByRole("button",{name:"Create task"}).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Enter a task title.");
  await title.fill("  Check release build  ");
  await page.getByLabel("Category").selectOption("Engineering");
  await page.getByRole("button",{name:"Create task"}).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("checkbox")).toHaveCount(7);
  await expect(page.getByRole("checkbox",{name:"Check release build"})).not.toBeChecked();
});

test("[SCRUM-11] [F02] cancel or save an edit to a single task", async ({page}) => {
  const edit = page.getByRole("button",{name:"Edit "+first});
  await edit.click();
  await page.getByLabel("Task title").fill("Discard me");
  await page.getByRole("button",{name:"Cancel"}).click();
  await edit.click();
  await expect(page.getByLabel("Task title")).toHaveValue(first);
  await page.getByLabel("Task title").fill("Review mockups");
  await page.getByRole("button",{name:"Save changes"}).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("checkbox",{name:"Review mockups"})).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(6);
  await expect(edit).toHaveCount(0);
});

test("[SCRUM-12] [F03] complete and reopen a task with persistent counts", async ({page}) => {
  const box = page.getByRole("checkbox",{name:first});
  await box.click();
  await expect(page.getByText("3 open · 3 completed")).toBeVisible();
  await page.reload();
  await expect(box).toBeChecked();
  await box.click();
  await expect(page.getByText("4 open · 2 completed")).toBeVisible();
  await page.reload();
  await expect(box).not.toBeChecked();
});

test("[SCRUM-13] [F04] filter tasks, clear a search and recover from an empty list", async ({page}) => {
  const boxes = page.getByRole("checkbox");
  await page.getByRole("button",{name:/^Open/}).click();
  await expect(boxes).toHaveCount(4);
  const search = page.getByRole("searchbox");
  await search.fill("dashboard");
  await expect(boxes).toHaveCount(1);
  await search.clear();
  await page.getByRole("button",{name:/^Completed/}).click();
  await expect(boxes).toHaveCount(2);
  await boxes.first().click();
  await expect(boxes).toHaveCount(1);
  await boxes.first().click();
  await expect(page.getByText("No completed tasks")).toBeVisible();
  await page.getByRole("button",{name:"Show all tasks"}).click();
  await expect(boxes).toHaveCount(6);
});

test("[SCRUM-13] [F04] fit the list and filters within the viewport", async ({page}, info) => {
  await expect(page.getByRole("button",{name:"New task"})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("tasks.png"),fullPage:true});
});
