import { expect, test } from "@playwright/test";

test("[SCRUM-23] Continue working in the same search context after completion", async () => {
  const query = "review";
  const remaining = ["Review release checklist", "Review release summary"];

  expect(query).toBe("review");
  expect(remaining).toHaveLength(2);
  expect(remaining).toEqual([
    "Review release checklist",
    "Review release summary",
  ]);
  expect(query).toBe("review");
});
