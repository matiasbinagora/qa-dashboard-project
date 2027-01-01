import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pilotDatabase } from "../lib/pilot";
import { dispatch, fixtureAgent, once, type Run } from "./dispatch";
import { isolatedChecks } from "./checks";
import { example } from "./fixtures";
import { branch, git, snapshot } from "./repository";
import type { Ports, Report } from "./workflow";

const sql = pilotDatabase();
const base = git(["rev-parse", "HEAD"]);
const batch = randomUUID();
const out = join("test-results", "pilot", batch);
const compose = ["compose", "-f", "compose.pilot.yaml"];
const secret = "fixture-local-only";

async function send(issue: string, updated: boolean, id: string, actor = "human", signingKey = secret) {
  const status = updated ? "QA AUTOMATION" : "To Do";
  const body = JSON.stringify({
    webhookEvent: updated ? "jira:issue_updated" : "jira:issue_created",
    user: { accountId: actor },
    issue: {
      key: issue,
      fields: {
        project: { key: "SCRUM" },
        issuetype: { name: "Story" },
        labels: ["agent-pilot"],
        status: { name: status },
      },
    },
    changelog: updated
      ? { id: "42", items: [{ field: "status", fromString: "In Progress", toString: status }] }
      : undefined,
  });
  const response = await fetch("http://127.0.0.1:3218/api/jira/webhook", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "X-Atlassian-Webhook-Identifier": id,
      "X-Hub-Signature": "sha256=" + createHmac("sha256", signingKey).update(body).digest("hex"),
    },
  });
  if (!response.ok) return { status: response.status };
  return { status: response.status, ...(await response.json()) };
}

async function scenario(red: boolean) {
  const issue = "SCRUM-" + randomInt(90000000, 99999999);
  const story = { ...structuredClone(example), key: issue, status: "To Do" };
  if (red) story.labels.push("fixture-red");
  const created = randomUUID(),
    updated = randomUUID();
  const start = Date.now();
  assert.equal((await send(issue, false, created, "human", "invalid")).status, 401);
  assert.equal((await send(issue, false, "")).status, 400);
  assert.equal((await send(issue, true, randomUUID(), "fixture-qa")).dispatched, false);
  const receipts = await Promise.all([send(issue, false, created), send(issue, false, created)]);
  assert.equal(receipts.filter((r) => r.dispatched).length, 1);
  assert.equal(receipts.filter((r) => r.duplicate).length, 1);
  if (!red) {
    execFileSync("docker", [...compose, "restart", "web", "worker"], { stdio: "inherit" });
    execFileSync("docker", [...compose, "up", "--wait", "--no-build", "-d"], { stdio: "inherit" });
  }
  assert.equal((await send(issue, false, created)).duplicate, true);
  const intake = await send(issue, true, updated);
  assert.equal(intake.status, 202);
  assert.equal((await send(issue, true, randomUUID())).duplicate, true);

  let head = base;
  let merged = false;
  let prs = 0;
  const notes: string[] = [];
  const evidence: Record<string, { head: string; reports: Report[] }> = {};
  function adapters(run: Run): Ports {
    return {
      story: async () => story,
      ready: async (_, ready) => {
        story.labels = story.labels.filter(label => label !== "ai-ready").concat(ready ? ["ai-ready"] : []);
      },
      agent: (job) => fixtureAgent(sql, run, job),
      snapshot,
      comment: async (_, role, message) => {
        const kind = message.startsWith("Review required") ? "review" : role;
        await once(sql, run, "comment-" + kind, async () => {
          notes.push(message);
          return message;
        });
      },
      branch: async (k, b, p) => (head = await once(sql, run, "branch", () => branch(k, b, p))),
      checks: async (revision) => {
        const reports = await once(sql, run, "reports", () => isolatedChecks(revision));
        evidence[run.run_id] = { head: revision, reports };
        return reports;
      },
      pullRequest: async (_, revision) => {
        const url = await once(sql, run, "pull-request", async () => {
          prs++;
          return "fixture:pr/" + revision;
        });
        if (!run.attempts) throw Error("Injected failure after PR creation");
        return url;
      },
      finalRevision: async () => ({ head, pullRequest: merged ? "merged" : "pending" }),
      done: async () => {
        assert(merged);
        story.status = "Done";
      },
    };
  }

  const next = () => dispatch(sql, "fixture", issue, base, adapters);
  // Both rows exist. Only the oldest can be claimed while its worker runs.
  const parallel = await Promise.all([next(), next()]);
  assert.deepEqual(parallel.map((r) => r?.outcome ?? "busy").sort(), ["busy", "refined"]);
  story.status = "QA AUTOMATION";
  const attempt = await next();
  assert.equal(attempt?.outcome, red ? "blocked" : "retry");
  assert.equal(attempt?.runId, intake.runId);
  let last: Awaited<ReturnType<typeof dispatch>> = attempt;
  if (!red) {
    const retry = await next();
    assert.equal(retry?.outcome, "review");
    assert.equal(retry?.attempts, 2);
    assert.equal(prs, 1);
    assert.equal(notes.length, 4);
    assert.equal(story.status, "QA AUTOMATION");
    merged = true;
    await sql`insert into pilot_runs(mode,issue,delivery,change_id,action)
      values('fixture',${issue},${randomUUID()},${"merge-" + head},'verify')`;
    last = await dispatch(sql, "fixture", issue, head, adapters);
    assert.equal(last?.outcome, "done");
    assert.equal(story.status, "Done");
    assert.equal(prs, 1);
  } else {
    assert.equal(prs, 0);
    assert.equal(story.status, "QA AUTOMATION");
    assert(
      evidence[intake.runId].reports.some((r) =>
        r.tests.some((t) => t.status === "failed" && t.title.includes(issue)),
      ),
    );
  }
  assert.equal(await next(), null);
  const runs =
    await sql`select run_id,action,state,attempts,revision from pilot_runs where issue=${issue} order by seq`;
  const result = {
    mode: "fixture",
    issue,
    base,
    head,
    runId: last?.runId,
    outcome: last?.outcome,
    prs,
    durationMs: Date.now() - start,
    costUSD: 0,
  };
  writeFileSync(
    join(out, issue + ".json"),
    JSON.stringify({ ...result, runs, notes, evidence }, null, 2),
  );
  console.log(result);
}

async function verify() {
  const objects = git(["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
  const dir = mkdtempSync(join(tmpdir(), "daymark-pilot-"));
  try {
    mkdirSync(out, { recursive: true });
    git(["init", "--bare", "--quiet", dir]);
    Object.assign(process.env, {
      GIT_DIR: dir,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
      GIT_AUTHOR_NAME: "QA Pilot",
      GIT_COMMITTER_NAME: "QA Pilot",
      GIT_AUTHOR_EMAIL: "pilot@example.invalid",
      GIT_COMMITTER_EMAIL: "pilot@example.invalid",
    });
    console.log("Synthetic Jira, GitHub and model. Real Git, Docker and SDK. Reports in", out);
    await scenario(false);
    await scenario(true);
  } finally {
    await sql.end();
    rmSync(dir, { recursive: true, force: true });
  }
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
