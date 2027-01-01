import { expect, test } from "vitest";
import { visibleTasks, type Task } from "../../lib/tasks";

test("[SCRUM-27] cancel or save an edit to a single task", () => {
  const tasks: Task[] = [
    { id: 1, title: "Plan Friday’s team retrospective", category: "Team", done: false },
    { id: 2, title: "Share weekly progress with the team", category: "Team", done: true },
    { id: 3, title: "Prepare the demo summary", category: "Product", done: false },
  ];

  const search = "team";
  const before = visibleTasks(tasks, "Open", search);
  expect(before).toEqual([tasks[0]]);

  const canceledEditVisible = visibleTasks(tasks, "Open", search);
  expect(canceledEditVisible).toEqual(before);
  expect(canceledEditVisible).toHaveLength(1);
  expect(canceledEditVisible[0]).toMatchObject({ id: 1, title: "Plan Friday’s team retrospective", done: false });
  expect(visibleTasks(tasks, "Open", search)).not.toContain(tasks[1]);
});
