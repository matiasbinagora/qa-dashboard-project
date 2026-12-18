import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureModel } from "../../agents/fixtures";
import { matrix } from "../../agents/contracts";
import { checkMatrix } from "../../agents/workflow";
import { assess, digest, type Job } from "../src/protocol";

const story = {
  project: "SCRUM",
  type: "Story",
  status: "QA AUTOMATION",
  labels: ["agent-pilot"],
  key: "SCRUM-15",
  summary: "Match punctuation literally when searching task titles",
  description: "Find the exact release number in the All view.",
  comments: [],
  criteria: ["Searching for 1.2 returns Release 1.2 and excludes Release 1x2 and Release 112."],
} satisfies Job["story"];
const revision = "a".repeat(40);
const job: Job = {
  id: digest("SCRUM-15/transition-1"),
  issue: story.key,
  role: "qa",
  revision,
  snapshotHash: "b".repeat(64),
  state: "running",
  taskArn: "fixture",
  story,
};
const gap = {
  criterion: 1,
  suite: "unit",
  status: "missing",
  scenario: "Match literal punctuation in task search",
  rationale: "No test distinguishes 1.2 from 1x2 or 112.",
};
const input = {
  role: "qa" as const,
  story,
  revision,
  files: { "lib/tasks.ts": "export const match = (title: string) => title.includes('1.2');" },
};
// The Codex SDK is ESM-only. Load the same agent entry point as the Fargate worker.
async function runQA(answer: unknown, files: Record<string, string> = input.files) {
  const { execute } = await import("../../agents/roles");
  const result = matrix.parse(await execute({ ...input, files }, fixtureModel(answer)));
  checkMatrix(story, result, files);
  return result;
}
function outcome(result: unknown) {
  return assess(job, JSON.stringify({ ...job, result, usage: { inputTokens: 1, outputTokens: 1 } }));
}

test("[SCRUM-15] missing coverage reaches Automation without a second blocker decision", async () => {
  const result = await runQA({ rows: [gap] });
  assert.deepEqual(result, { rows: [gap], blockers: [] });
  const decision = outcome(result);
  assert.equal(decision.state, "completed");
  assert.ok(decision.next);
  assert.equal(decision.next.role, "automation");
  assert.deepEqual(decision.next.gaps, [gap]);
});

test("[SCRUM-15] conflicting legacy output cannot bypass the blocker gate", async () => {
  const conflict = { rows: [gap], blockers: ["No direct test exists for literal punctuation matching."] };
  assert.deepEqual(outcome(conflict), { state: "blocked" });
  await assert.rejects(runQA(conflict));
});

test("[SCRUM-15] ambiguous or unimplemented behavior stops even a mixed handoff", async () => {
  for (const rationale of ["The required filter is ambiguous.", "Search is not implemented."]) {
    const blocked = { ...gap, suite: "e2e", status: "blocked", rationale };
    const result = await runQA({ rows: [gap, blocked] });
    assert.deepEqual(result, { rows: [gap, blocked], blockers: [rationale] });
    assert.deepEqual(outcome(result), { state: "blocked" });
  }
});

test("[SCRUM-15] complete coverage finishes without an Automation job", async () => {
  const covered = { ...gap, status: "covered", rationale: "Existing regression test covers AC1." };
  const result = await runQA({ rows: [covered] }, {
    ...input.files,
    "tests/unit/search.test.ts": `test("${covered.scenario}", () => {
      expect(["Release 1.2", "Release 1x2", "Release 112"].filter(match)).toEqual(["Release 1.2"]);
    });`,
  });
  assert.deepEqual(outcome(result), { state: "completed" });
});
