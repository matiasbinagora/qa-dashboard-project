import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-14] visibleTasks returns both matching open and completed tasks in original order and excludes unrelated tasks", () => {
  const tasks: Task[] = [
    { id: 1, title: "Ship release", category: "Product", done: false },
    { id: 2, title: "Ship release", category: "Engineering", done: true },
    { id: 3, title: "Unrelated task", category: "Team", done: false },
  ];

  expect(visibleTasks(tasks, "All", "  ship release  ")).toEqual([tasks[0], tasks[1]]);
  expect(visibleTasks(tasks, "All", "  ship release  ")).not.toContain(tasks[2]);
});
