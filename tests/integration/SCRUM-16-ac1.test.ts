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

test("[SCRUM-16] Preserve accents when searching open tasks", async () => {
  await store.apply({ type: "create", draft: { title: "REVISIÓN", category: "General" } });
  await store.apply({ type: "create", draft: { title: "REVISION", category: "General" } });
  await store.apply({ type: "create", draft: { title: "Revisión final", category: "General" } });
  const [revisionFinal] = (await store.list()).filter((task) => task.title === "Revisión final");
  await store.apply({ type: "status", id: revisionFinal.id, done: true });

  const tasks = await store.list();
  expect(visibleTasks(tasks, "Open", " revisión ")).toEqual(
    tasks.filter((task) => task.title === "REVISIÓN"),
  );
  expect(visibleTasks(tasks, "Open", " revisión ")).not.toContainEqual(
    expect.objectContaining({ title: "REVISION" }),
  );
  expect(visibleTasks(tasks, "Open", " revisión ")).not.toContainEqual(
    expect.objectContaining({ title: "Revisión final" }),
  );
});
