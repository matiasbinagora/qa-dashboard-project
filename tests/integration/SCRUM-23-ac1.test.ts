import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-23] Complete a searched task and keep the query/results", async () => {
  const tasks: Task[] = [
    { id: 1, title: "Review release notes", category: "Product", done: false },
    { id: 2, title: "Review release checklist", category: "Engineering", done: false },
    { id: 3, title: "Archive old draft", category: "General", done: false },
  ];

  const search = "review";
  const initial = visibleTasks(tasks, "Open", search);
  expect(initial).toHaveLength(2);
  expect(initial.map((task) => task.title)).toEqual([
    "Review release notes",
    "Review release checklist",
  ]);

  const completedTask = { ...tasks[0], done: true };
  const remaining = visibleTasks([completedTask, tasks[1], tasks[2]], "Open", search);

  expect(remaining).toHaveLength(1);
  expect(remaining[0]).toMatchObject({ id: 2, title: "Review release checklist", done: false });
  expect(visibleTasks([completedTask, tasks[1], tasks[2]], "Open", search)).toEqual(remaining);
});
