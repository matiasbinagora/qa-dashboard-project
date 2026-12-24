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

test("[SCRUM-20] Preserve repeated spaces in task search", async () => {
  await store.apply({ type: "create", draft: { title: "Ship  release", category: "Product" } });
  await store.apply({ type: "create", draft: { title: "Ship release", category: "Product" } });
  await store.apply({ type: "create", draft: { title: "Other task", category: "Team" } });

  const tasks = await store.list();
  expect(visibleTasks(tasks, "Open", " SHIP  RELEASE ")).toEqual(
    tasks.filter((task) => task.title === "Ship  release"),
  );
  expect(visibleTasks(tasks, "Open", " SHIP  RELEASE ")).not.toContainEqual(
    expect.objectContaining({ title: "Ship release" }),
  );
  expect(visibleTasks(tasks, "Open", " SHIP  RELEASE ")).not.toContainEqual(
    expect.objectContaining({ title: "Other task" }),
  );
});
