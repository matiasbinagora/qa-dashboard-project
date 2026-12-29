import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-23] Continue working in the same search context after completion", async () => {
  const tasks: Task[] = [
    { id: 1, title: "Review release notes", category: "Product", done: false },
    { id: 2, title: "Review release checklist", category: "Engineering", done: false },
    { id: 3, title: "Review release summary", category: "Team", done: false },
  ];

  const search = "review";
  const visible = visibleTasks([{ ...tasks[0], done: true }, tasks[1], tasks[2]], "Open", search);

  expect(visible).toHaveLength(2);
  expect(visible.map((task) => task.title)).toEqual([
    "Review release checklist",
    "Review release summary",
  ]);
  expect(visibleTasks([{ ...tasks[0], done: true }, tasks[1], tasks[2]], "Open", search)).toEqual(visible);
});
