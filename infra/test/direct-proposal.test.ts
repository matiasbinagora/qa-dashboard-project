import assert from "node:assert/strict";
import { test } from "node:test";
import { publishDirectProposal, readAutomationReport } from "../src/direct-proposal";
import { botLogin, repo } from "../src/github";
import { digest } from "../src/protocol";

const issue = "SCRUM-26";
const qaJobId = "a".repeat(64);
const id = digest(qaJobId + "/automation");
const revision = "b".repeat(40);
const head = "c".repeat(40);
const url = `https://github.com/${repo}/pull/37`;
const branch = "qa/SCRUM-26-" + qaJobId.slice(0, 16);
const files = [{ path: "e2e/SCRUM-26-ac1.spec.ts", source: "// Proposed test source" }];
const endpoint = "repos/" + repo;
const pr = { html_url: url, user: { login: botLogin }, head: { sha: head }, draft: false, state: "open" };

function fixture(changes = files) {
  const report = JSON.stringify({ id, issue, revision, role: "automation", taskArn: "task", result: { files: changes } });
  const record = {
    id, issue, revision, role: "automation", taskArn: "task", state: "completed", qaJobId,
    reportHash: digest(report),
    story: {
      key: issue, project: "SCRUM", type: "Story", labels: ["agent-pilot"], status: "QA AUTOMATION",
      summary: "Keep search active", criteria: ["Keep the search term"], description: "", comments: [],
    },
    gaps: [{ criterion: 1, suite: "e2e", status: "missing", rationale: "Missing case", scenario: "Reopen a task" }],
  };
  return { record, report };
}

test("[SCRUM-26] opens a bot PR with the proposed scenarios, paths and manual checks", async () => {
  const { record, report } = fixture();
  const { job, changes } = await readAutomationReport(record, async path => {
    assert.equal(path, `reports/automation/${id}.json`);
    return report;
  });
  const calls: string[] = [];
  const actual = await publishDirectProposal(job, changes, [], async (path, body, allowMissing) => {
    calls.push(path.split("?")[0]);
    if (path.startsWith(endpoint + "/pulls?")) return [];
    if (path === endpoint + "/git/ref/heads/" + branch) {
      assert.equal(allowMissing, true);
      return undefined;
    }
    if (path === endpoint + "/git/refs") {
      assert.deepEqual(body, { ref: "refs/heads/" + branch, sha: revision });
      return {};
    }
    if (path === "graphql") {
      assert.match(JSON.stringify(body), /createCommitOnBranch/);
      assert.deepEqual(body && "variables" in body && body.variables, { input: {
        branch: { repositoryNameWithOwner: repo, branchName: branch }, expectedHeadOid: revision,
        message: { headline: "[SCRUM-26] Propose test coverage", body: "Daymark proposal " + id },
        fileChanges: { additions: [{ path: files[0].path, contents: Buffer.from(files[0].source + "\n").toString("base64") }] },
      } });
      return { data: { createCommitOnBranch: { commit: { oid: head } } } };
    }
    assert.equal(path, endpoint + "/pulls");
    assert.ok(body && "body" in body);
    assert.match(String(body.body), /AC1 — Keep the search term/);
    assert.match(String(body.body), /Reopen a task/);
    assert.match(String(body.body), /e2e\/SCRUM-26-ac1\.spec\.ts/);
    assert.match(String(body.body), /npm run test:e2e/);
    assert.match(String(body.body), /does not execute the proposed tests/);
    assert.equal("draft" in body && body.draft, false);
    return pr;
  });
  assert.equal(actual, url);
  assert.deepEqual(calls, [endpoint + "/pulls", endpoint + "/git/ref/heads/" + branch,
    endpoint + "/git/refs", "graphql", endpoint + "/pulls"]);
});

test("[SCRUM-26] retries resume a bot commit or reuse its PR without a second commit", async () => {
  const { record, report } = fixture();
  const { job, changes } = await readAutomationReport(record, async () => report);
  assert.equal(await publishDirectProposal(job, changes, [], async (path, body) => {
    if (path.startsWith(endpoint + "/pulls?")) return [];
    if (path.includes("/git/ref/heads/")) return { object: { sha: head } };
    if (path === endpoint + "/commits/" + head) return {
      author: { login: botLogin }, commit: { message: "Proposal\n\nDaymark proposal " + id }, parents: [{ sha: revision }],
    };
    assert.equal(path, endpoint + "/pulls");
    assert.ok(body);
    return pr;
  }), url);
  for (const state of ["open", "closed"]) {
    assert.equal(await publishDirectProposal(job, changes, [], async (path, body) => {
      assert.ok(path.startsWith(endpoint + "/pulls?"));
      assert.equal(body, undefined);
      return [{ ...pr, state }];
    }), state === "open" ? url : undefined);
  }
});

test("[SCRUM-26] publication cannot route a corrupt report or application file to GitHub", async () => {
  const { record, report } = fixture([{ path: "app/page.tsx", source: "// Applicant source" }]);
  await assert.rejects(readAutomationReport(record, async () => report), /Unexpected test file destinations/);
  await assert.rejects(readAutomationReport(record, async () => report + " "), /Unexpected Automation report digest/);
});
