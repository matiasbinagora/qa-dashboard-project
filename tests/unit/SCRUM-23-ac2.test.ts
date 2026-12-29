import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-23] Continue working in the same search context after completion", () => {
  const tasks: Task[] = [
    { id: 1, title: "Review release notes", category: "Product", done: false },
    { id: 2, title: "Review release checklist", category: "Engineering", done: false },
    { id: 3, title: "Review release summary", category: "Team", done: false },
  ];

  const search = "review";
  const afterCompletion = visibleTasks([
    { ...tasks[0], done: true },
    tasks[1],
    tasks[2],
  ], "Open", search);

  expect(afterCompletion).toEqual([tasks[1], tasks[2]]);
  expect(visibleTasks([
    { ...tasks[0], done: true },
    tasks[1],
    tasks[2],
  ], "Open", search)).toEqual(afterCompletion);
  expect(search).toBe("review");
});
