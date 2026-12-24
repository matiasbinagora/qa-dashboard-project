import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-20] Preserve repeated spaces in task search", () => {
  const tasks: Task[] = [
    { id: 1, title: "Ship  release", category: "Product", done: false },
    { id: 2, title: "Ship release", category: "Product", done: false },
    { id: 3, title: "Other task", category: "Team", done: false },
  ];

  expect(visibleTasks(tasks, "Open", " SHIP  RELEASE ")).toEqual([tasks[0]]);
  expect(visibleTasks(tasks, "Open", " SHIP  RELEASE ")).not.toContain(tasks[1]);
  expect(visibleTasks(tasks, "Open", " SHIP  RELEASE ")).not.toContain(tasks[2]);
});
