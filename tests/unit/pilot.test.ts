import { expect, test } from "vitest";
import { classify } from "../../lib/pilot";
import { renderDraft } from "../../agents/contracts";
import { criteria } from "../../agents/jira";
import { execute } from "../../agents/roles";
import { answers, example, fixtureModel } from "../../agents/fixtures";

const actor = { accountId: "human" };
const bot = "bot-account";
const fields = {
  project: { key: "SCRUM" },
  issuetype: { name: "Story" },
  labels: ["agent-pilot"],
  status: { name: "QA AUTOMATION" },
};
const issue = { key: "SCRUM-14", fields };
const transition = { field: "status", fromString: "In Progress", toString: "QA AUTOMATION" };
const update = {
  webhookEvent: "jira:issue_updated",
  user: actor,
  issue,
  changelog: { id: "18", items: [transition] },
};

test("[SCRUM-14] identify a real QA handoff independently of the delivery ID", () => {
  expect(classify(update, [bot]).job).toEqual({
    issue: issue.key,
    action: "updated",
    change: "transition-18",
    previous: "In Progress",
  });
  const later = { ...update, changelog: { ...update.changelog, id: "19" } };
  expect(classify(later, [bot]).job?.change).toBe("transition-19");
});

test("[SCRUM-14] never start QA from a bot echo, a description edit or an inconsistent transition", () => {
  for (const event of [
    { ...update, user: { accountId: bot } },
    { ...update, user: undefined },
    { ...update, changelog: undefined },
    { ...update, issue: { ...issue, fields: { ...fields, status: { name: "Done" } } } },
    { ...update, issue: { ...issue, fields: { ...fields, labels: ["foundation", "agent-pilot"] } } },
    ...[{ field: "description" }, { fromString: "QA AUTOMATION" }, { toString: "Done" }].map(
      (change) => ({
        ...update,
        changelog: { id: "18", items: [{ ...transition, ...change }] },
      }),
    ),
  ])
    expect(classify(event, [bot]).job).toBeUndefined();
});

test("[SCRUM-14] creation only refines a new eligible Story", () => {
  const create = { webhookEvent: "jira:issue_created", issue };
  expect(classify(create, [bot]).job).toBeUndefined();
  const fresh = { ...issue, fields: { ...fields, status: { name: "To Do" } } };
  expect(classify({ ...create, issue: fresh }, [bot]).job?.action).toBe("created");
});

test("[SCRUM-14] acceptance criteria must be explicitly and sequentially numbered", () => {
  expect(criteria("Header\nAC1: First\nAC2: Second")).toEqual(["First", "Second"]);
  expect(criteria("AC2: Missing first criterion")).toEqual([]);
  expect(criteria("AC1: First\nAC1: Duplicate")).toEqual([]);
  expect(criteria("AC1:\nAC2: Empty first criterion")).toEqual([]);
});

test("[SCRUM-14] capture usage separately from structured role results", async () => {
  const usage: unknown[] = [];
  const result = await execute(
    { role: "product", story: { ...example, status: "To Do" } },
    fixtureModel(answers.product),
    undefined,
    (value) => usage.push(value),
  );
  expect(result).toEqual(renderDraft(answers.product));
  expect(usage).toEqual([{ inputTokens: 0, outputTokens: 0 }]);
});

test("[SCRUM-14] render numbered criteria from separate clauses, rejecting incomplete drafts", () => {
  expect(() => renderDraft({ description: "No acceptance criteria", questions: [] })).toThrow();
  expect(() => renderDraft({ ...answers.product, criteria: [] })).toThrow();
  const draft = renderDraft({
    ...answers.product,
    criteria: [...answers.product.criteria, { given: "a task", when: "I search", then: "it matches" }],
  });
  expect(criteria(draft.description)).toEqual([
    ...example.criteria,
    "Given a task, when I search, then it matches",
  ]);
});

test("[SCRUM-14] reject rows outside an explicit unit scope while retaining in-scope blockers", async () => {
  const input = {
    role: "qa",
    story: example,
    level: "unit",
    revision: "a".repeat(40),
    files: {},
  } as const;
  const row = answers.qa.rows[0];
  const blocked = { rows: [{ ...row, status: "blocked", rationale: "Behavior is unspecified." }] };
  expect(await execute(input, fixtureModel(blocked))).toEqual({ ...blocked, blockers: ["Behavior is unspecified."] });
  const extra = { rows: [row, { ...row, suite: "integration", status: "blocked" }] };
  await expect(execute(input, fixtureModel(extra))).rejects.toThrow();
});
