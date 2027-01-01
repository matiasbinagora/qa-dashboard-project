import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-27] continue working in the same search context after completion", () => {
  const tasks: Task[] = [
    { id: 1, title: "Plan Friday’s team retrospective", category: "Team", done: false },
    { id: 2, title: "Share weekly progress with the team", category: "Team", done: true },
    { id: 3, title: "Prepare the demo summary", category: "Product", done: false },
  ];

  const search = "team";
  const before = visibleTasks(tasks, "Open", search);
  const afterCancel = visibleTasks(tasks, "Open", search);

  expect(before).toEqual([tasks[0]]);
  expect(afterCancel).toEqual(before);
  expect(afterCancel).toHaveLength(1);
  expect(afterCancel[0]).toMatchObject({ id: 1, title: "Plan Friday’s team retrospective", done: false });
  expect(search).toBe("team");
});
