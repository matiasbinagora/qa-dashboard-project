import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-15] Match punctuation literally when searching task titles", () => {
  const tasks: Task[] = [
    { id: 1, title: "Release 1.2", category: "Product", done: false },
    { id: 2, title: "Release 1x2", category: "Product", done: false },
    { id: 3, title: "Release 112", category: "Product", done: false },
  ];

  expect(visibleTasks(tasks, "All", "1.2")).toEqual([tasks[0]]);
  expect(visibleTasks(tasks, "All", "1.2")).not.toContain(tasks[1]);
  expect(visibleTasks(tasks, "All", "1.2")).not.toContain(tasks[2]);
});
