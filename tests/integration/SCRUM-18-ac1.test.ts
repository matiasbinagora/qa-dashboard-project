import { execFileSync } from "node:child_process";
import { beforeEach, afterAll, expect, test } from "vitest";
import { taskStore } from "../../lib/store";
import { visibleTasks } from "../../lib/tasks";

const store = taskStore("test");

beforeEach(() => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
});

afterAll(() => {
  store.close();
});

test("[SCRUM-18] Preserve search term when switching status filters", async () => {
  const tasks = await store.list();
  expect(visibleTasks(tasks, "Open", "team")).toEqual(
    tasks.filter((task) => !task.done && task.title === "Plan Friday’s team retrospective"),
  );
  expect(visibleTasks(tasks, "Completed", "team")).toEqual(
    tasks.filter((task) => task.done && task.title === "Share weekly progress with the team"),
  );
  expect(visibleTasks(tasks, "Open", "team")).not.toContainEqual(
    expect.objectContaining({ title: "Share weekly progress with the team" }),
  );
});
