import { expect, test } from "vitest";
import { validate, visibleTasks, type Task } from "../../lib/tasks";

const tasks: Task[] = [
  { id: 1, title: "Design review", category: "Design", done: false },
  { id: 2, title: "Release notes", category: "Product", done: true },
];

test("[SCRUM-10] [F01] validate title boundaries", () => {
  for (const title of ["", "  \t", "a".repeat(121)]) {
    expect(validate({ title, category: "General" })).toBeTruthy();
  }
  expect(validate({ title: "a".repeat(120), category: "General" })).toBeUndefined();
});

test("[SCRUM-13] [F04] filter by status and combine with title search", () => {
  expect(visibleTasks(tasks, "All")).toEqual(tasks);
  expect(visibleTasks(tasks, "Open")).toEqual([tasks[0]]);
  expect(visibleTasks(tasks, "Completed")).toEqual([tasks[1]]);
  expect(visibleTasks(tasks, "Open", " RELEASE ")).toEqual([]);
  expect(visibleTasks(tasks, "Completed", " RELEASE ")).toEqual([tasks[1]]);
});
