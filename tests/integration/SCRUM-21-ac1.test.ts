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

test("[SCRUM-21] Spaces-only search keeps open tasks visible", async () => {
  await store.apply({ type: "create", draft: { title: "Review release notes", category: "General" } });
  await store.apply({ type: "create", draft: { title: "Archive old draft", category: "General" } });

  const [review] = (await store.list()).filter((task) => task.title === "Review release notes");
  const [archive] = (await store.list()).filter((task) => task.title === "Archive old draft");
  await store.apply({ type: "status", id: archive.id, done: true });

  const tasks = await store.list();
  expect(visibleTasks(tasks, "Open", "   ")).toEqual(
    tasks.filter((task) => !task.done),
  );
  expect(visibleTasks(tasks, "Open", "   ")).not.toContainEqual(
    expect.objectContaining({ title: "Archive old draft" }),
  );
  expect(visibleTasks(tasks, "Open", "   ")).toContainEqual(
    expect.objectContaining({ id: review.id, done: false }),
  );
});
