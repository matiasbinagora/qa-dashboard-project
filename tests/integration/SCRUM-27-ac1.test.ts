import { execFileSync } from "node:child_process";
import { afterAll, beforeEach, expect, test } from "vitest";
import { taskStore } from "../../lib/store";
import { visibleTasks } from "../../lib/tasks";

const store = taskStore("test");

beforeEach(() => {
  execFileSync(process.execPath, ["scripts/reset.mjs", "test"]);
});

afterAll(() => {
  store.close();
});

test("[SCRUM-27] preserve search term when switching status filters", async () => {
  const tasks = await store.list();
  const before = visibleTasks(tasks, "Open", "team");

  expect(before).toEqual(
    tasks.filter((task) => !task.done && task.title.toLowerCase().includes("team")),
  );
  expect(before).toHaveLength(1);
  expect(before[0]).toMatchObject({ title: "Plan Friday’s team retrospective", done: false });

  const afterCancel = visibleTasks(tasks, "Open", "team");
  expect(afterCancel).toEqual(before);
  expect(afterCancel).not.toContainEqual(
    expect.objectContaining({ title: "Share weekly progress with the team" }),
  );
});
