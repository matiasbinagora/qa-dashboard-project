import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-18] Preserve search term when switching status filters", () => {
  const tasks: Task[] = [
    { id: 1, title: "Plan Friday’s team retrospective", category: "Team", done: false },
    { id: 2, title: "Share weekly progress with the team", category: "Team", done: true },
    { id: 3, title: "Unrelated planning note", category: "General", done: false },
  ];

  expect(visibleTasks(tasks, "Open", "team")).toEqual([tasks[0]]);
  expect(visibleTasks(tasks, "Completed", "team")).toEqual([tasks[1]]);
  expect(visibleTasks(tasks, "Open", "team")).not.toContain(tasks[1]);
});
