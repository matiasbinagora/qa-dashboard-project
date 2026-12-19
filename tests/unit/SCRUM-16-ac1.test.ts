import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-16] Preserve accents when searching open tasks", () => {
  const tasks: Task[] = [
    { id: 1, title: "REVISIÓN", category: "General", done: false },
    { id: 2, title: "REVISION", category: "General", done: false },
    { id: 3, title: "Revisión final", category: "General", done: true },
  ];

  expect(visibleTasks(tasks, "Open", " revisión ")).toEqual([tasks[0]]);
  expect(visibleTasks(tasks, "Open", " revisión ")).not.toContain(tasks[1]);
  expect(visibleTasks(tasks, "Open", " revisión ")).not.toContain(tasks[2]);
});
