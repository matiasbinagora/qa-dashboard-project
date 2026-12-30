import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-23] Complete a searched task and keep the query/results", () => {
  const tasks: Task[] = [
    { id: 1, title: "Review release notes", category: "Product", done: false },
    { id: 2, title: "Review release checklist", category: "Engineering", done: false },
    { id: 3, title: "Archive old draft", category: "General", done: false },
  ];

  const before = visibleTasks(tasks, "Open", "review");
  expect(before).toEqual([tasks[0], tasks[1]]);

  const after = visibleTasks(
    [
      { ...tasks[0], done: true },
      tasks[1],
      tasks[2],
    ],
    "Open",
    "review",
  );

  expect(after).toEqual([tasks[1]]);
  expect(after).not.toContain(tasks[2]);
  expect(after.map((task) => task.title)).toEqual(["Review release checklist"]);
});
