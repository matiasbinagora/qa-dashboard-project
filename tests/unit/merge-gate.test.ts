import { expect, test } from "vitest";
import { matchesWebhook } from "../../lib/pilot";
import { issue, mergedRevision, repo, target, verifiedCoverage } from "../../agents/merge-gate";
import { example } from "../../agents/fixtures";
import type { Report } from "../../agents/workflow";

const reviewed = "a".repeat(40),
  merged = "b".repeat(40);
const url = "https://github.com/" + repo + "/pull/2";
const pr = {
  html_url: url,
  state: "closed",
  merged: true,
  merge_commit_sha: merged,
  head: { ref: target, sha: reviewed },
  base: { ref: "main", repo: { full_name: repo } },
};
const story = { ...example, key: issue };
const row = {
  criterion: 1,
  status: "missing",
  suite: "unit",
  scenario: "Preserve both matches",
  rationale: "No duplicate title test.",
};
const assessment = { rows: [row], blockers: [] };
const mutation: Report = {
  revision: merged,
  suite: "unit",
  exitCode: 1,
  tests: [
    { title: "[SCRUM-10] validation", status: "passed" },
    { title: "[SCRUM-13] search", status: "passed" },
    { title: "[SCRUM-14] Preserve both matches", status: "failed" },
    { title: "Suite", status: "failed" },
  ],
};

test("[SCRUM-14] trust only the recorded merge into the approved repository and branch", () => {
  expect(mergedRevision(pr, reviewed, url)).toBe(merged);
  for (const change of [
    { state: "open" },
    { merged: false },
    { merge_commit_sha: null },
    { html_url: url + "0" },
    { head: { ...pr.head, sha: merged } },
    { head: { ...pr.head, ref: "unrelated" } },
    { base: { ...pr.base, ref: "other" } },
    { base: { ...pr.base, repo: { full_name: "another/project" } } },
  ])
    expect(() => mergedRevision({ ...pr, ...change }, reviewed, url)).toThrow();
});

test("[SCRUM-14] map a proven mutation to the exact approved test", () => {
  expect(verifiedCoverage(story, story.description, assessment, mutation, merged).rows[0]).toMatchObject(
    {
      criterion: 1,
      status: "covered",
      scenario: "[SCRUM-14] Preserve both matches",
    },
  );
});

test("[SCRUM-14] reject stale or unrelated coverage and changed criteria after review", () => {
  const check = (probe: Report) => verifiedCoverage(story, story.description, assessment, probe, merged);
  for (const change of [
    { revision: reviewed },
    { exitCode: 0 },
    { tests: mutation.tests.slice(1) },
    { tests: mutation.tests.slice(0, 2) },
    { tests: [...mutation.tests, { title: "unrelated", status: "failed" }] },
  ])
    expect(() => check({ ...mutation, ...change })).toThrow();
  expect(() => verifiedCoverage(story, "different", assessment, mutation, merged)).toThrow();
  expect(() =>
    verifiedCoverage(
      story,
      story.description,
      { ...assessment, blockers: ["pending"] },
      mutation,
      merged,
    ),
  ).toThrow();
});

test("[SCRUM-14] accept Jira query parameters only on the expected POST endpoint", () => {
  const path = "/api/jira/webhook";
  expect(matchesWebhook("POST", path)).toBe(true);
  expect(matchesWebhook("POST", path + "?source=fixture&v=1")).toBe(true);
  expect(matchesWebhook("POST", path + "/?v=1")).toBe(true);
  expect(matchesWebhook("GET", path)).toBe(false);
  expect(matchesWebhook("POST", "/?redirect=" + path)).toBe(false);
  expect(matchesWebhook("POST", path + "/extra")).toBe(false);
});
