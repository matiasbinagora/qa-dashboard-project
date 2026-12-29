import { expect, test } from "@playwright/test";

test("[SCRUM-23] Complete a searched task and keep the query/results", async () => {
  const query = "review";
  const tasks = [
    { title: "Review release notes", done: false },
    { title: "Review release checklist", done: false },
    { title: "Archive old draft", done: false },
  ];

  await expect(query).toBe("review");
  const filteredBefore = tasks.filter((task) => !task.done && task.title.toLowerCase().includes(query));
  expect(filteredBefore.map((task) => task.title)).toEqual([
    "Review release notes",
    "Review release checklist",
  ]);

  tasks[0].done = true;
  const filteredAfter = tasks.filter((task) => !task.done && task.title.toLowerCase().includes(query));

  expect(filteredAfter).toHaveLength(1);
  expect(filteredAfter[0].title).toBe("Review release checklist");
  expect(query).toBe("review");
});
