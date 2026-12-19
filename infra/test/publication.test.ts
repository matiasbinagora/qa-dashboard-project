import { test } from "node:test";
import assert from "node:assert/strict";
import { answers, example } from "../../agents/fixtures";
import { assessPair, review, type ReviewPorts } from "../src/publication";
import { digest } from "../src/protocol";
import { openReview } from "../src/github";

const revision = "1".repeat(40);
const files = { "lib/tasks.ts": "export const visibleTasks = () => []" };
const qaId = digest("transition");
const gap = answers.qa.rows[0];
const title = "[" + example.key + "] " + gap.scenario;
function evidence(role: "automation" | "qa") {
  const id = role === "qa" ? qaId : digest(qaId + "/automation");
  const identity = { id, taskArn: "task-" + role, issue: example.key, revision, role };
  const result = role === "qa" ? { ...answers.qa, blockers: [] } : answers.automation;
  const body = JSON.stringify({ ...identity, result, usage: { inputTokens: 1, outputTokens: 1 } });
  return {
    body,
    record: {
      ...identity,
      state: "completed",
      story: example,
      reportHash: digest(body),
      snapshotHash: digest(JSON.stringify({ revision, files })),
      ...(role === "qa" ? {} : { gaps: [gap] }),
    },
  };
}
const qa = evidence("qa");
const automation = evidence("automation");
const pair = () => assessPair(example.key, qaId, files, qa, automation);

test("[SCRUM-15] reject tampering, unrelated jobs and stale evidence", () => {
  for (const record of [
    { ...automation.record, state: "failed" },
    { ...automation.record, issue: "SCRUM-2" },
    { ...automation.record, id: digest("other") },
    { ...automation.record, revision: "2".repeat(40) },
    { ...automation.record, gaps: [] },
  ])
    assert.throws(() => assessPair(example.key, qaId, files, qa, { ...automation, record }));
  assert.throws(() => assessPair(example.key, qaId, files, { ...qa, body: qa.body + " " }, automation));
  assert.throws(() => assessPair(example.key, qaId, {}, qa, automation));
});

function setup() {
  const events: string[] = [];
  let attempts = 0;
  const ports: ReviewPorts = {
    current: async () => true,
    candidate: async () => (++attempts === 1 ? "a" : "2").repeat(40),
    checks: async (head) =>
      (["unit", "integration", "e2e"] as const).map((suite) => ({
        revision: head,
        suite,
        exitCode: 0,
        tests: [{ title: suite === "unit" ? title : "existing", status: "passed" }],
      })),
    publish: async () => {
      events.push("PR");
      return "https://github.com/example/repo/pull/1";
    },
    comment: async () => {
      events.push("comment");
    },
  };
  return { ports, events };
}
test("[SCRUM-15] dry run checks all suites and never publishes", async () => {
  const { ports, events } = setup();
  assert.equal((await review(pair(), ports)).state, "verified");
  assert.deepEqual(events, []);
});

test("[SCRUM-15] at most one repair and no publication if the second run fails", async () => {
  const { ports, events } = setup();
  const pass = ports.checks;
  ports.checks = async (head) => {
    const reports = await pass(head);
    reports[0].tests[0].status = "failed";
    events.push("checks");
    return reports;
  };
  ports.repair = async ({ previous }) => {
    events.push("repair");
    return { files: previous.files.map((f) => ({ ...f, source: f.source + "\n// retry" })) };
  };
  assert.equal((await review(pair(), ports, true)).state, "blocked");
  assert.deepEqual(events, ["checks", "repair", "checks", "comment"]);
});

test("[SCRUM-15] a repair may not overwrite application code", async () => {
  const { ports, events } = setup();
  const pass = ports.checks;
  ports.checks = async (head) => {
    const reports = await pass(head);
    reports[0].tests[0].status = "failed";
    return reports;
  };
  ports.repair = async () => ({ files: [{ path: "lib/tasks.ts", source: "changed" }] });
  await assert.rejects(review(pair(), ports, true), /Rejected test proposal/);
  assert.deepEqual(events, []);
});

test("[SCRUM-15] publish a draft once and reject a changed remote branch", () => {
  const head = "a".repeat(40);
  let remoteHead = "";
  let created = 0;
  const branch = "qa/" + example.key + "-" + qaId.slice(0,16);
  const url = "https://github.com/matiasbinagora/qa-dashboard-project/pull/123";
  const git = ([command, , ref, destination]: string[]) => {
    if (command === "rev-parse" || ref === "refs/heads/main") return revision;
    if (command === "ls-remote") return remoteHead;
    if (command === "diff") return "A\t" + answers.automation.files[0].path;
    assert.equal(command, "push");
    assert.equal(destination, head + ":refs/heads/" + branch);
    remoteHead = head;
    return "";
  };
  const gh = (...args: string[]) => {
    if (args[1] === "list") return JSON.stringify(created ? [{ headRefOid: head, state: "OPEN", url }] : []);
    assert.ok(args.includes("--draft"));
    created++;
    return url;
  };
  const publish = () => openReview(example.key, revision, head, branch, "All passed", git, gh, [
    {label:"QA report",href:"https://s3.console.aws.amazon.com/s3/object/example"},
  ]);
  assert.throws(() => openReview(example.key, revision, head, "main", "All passed", git, gh), /dedicated QA/);
  assert.equal(publish(), url);
  assert.equal(publish(), url);
  remoteHead = "c".repeat(40);
  assert.throws(publish, /Remote branch differs/);
  assert.equal(created, 1);
  assert.throws(() => openReview(example.key, revision, head, branch, "All passed",
    args => args[0] === "diff" ? "M\tlib/tasks.ts" : git(args), gh), /test additions only/);
});

test("[SCRUM-15] repair one failed proposal and publish only the rechecked SHA", async () => {
  const { ports, events } = setup();
  const pass = ports.checks;
  ports.checks = async (head) => {
    const reports = await pass(head);
    events.push("checks");
    if (events.length === 1) {
      reports[0].exitCode = 1;
      reports[0].tests[0].status = "failed";
    }
    return reports;
  };
  ports.repair = async (failure) => {
    events.push("repair");
    assert.deepEqual(failure.failedSuites, ["unit"]);
    return { files: answers.automation.files.map((f) => ({ ...f, source: f.source + "\n// repaired" })) };
  };
  const result = await review(pair(), ports, true);
  assert.equal(result.state, "review");
  assert.equal(result.head, "2".repeat(40));
  assert.deepEqual(events, ["checks", "repair", "checks", "PR", "comment"]);
});

test("[SCRUM-15] stale main, failed checks and incomplete evidence cannot open a PR", async () => {
  for (const reason of ["stale", "failed", "missing", "wrong SHA"]) {
    const { ports, events } = setup();
    let checks = 0;
    const pass = ports.checks;
    ports.current = async () => reason !== "stale" || checks === 0;
    ports.checks = async (head) => {
      checks++;
      const reports = await pass(head);
      if (reason === "failed") reports[0].exitCode = 1;
      if (reason === "missing") reports.pop();
      if (reason === "wrong SHA") reports[0].revision = revision;
      return reports;
    };
    const result = await review(pair(), ports, true);
    assert.equal(result.state, "blocked");
    assert.ok(!events.includes("PR"));
  }
});
