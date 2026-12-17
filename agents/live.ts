import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { enqueue, pilotDatabase } from "../lib/pilot";
import { dispatch, once, type Run } from "./dispatch";
import { jiraPilot } from "./jira";
import { branch, git, snapshot } from "./repository";
import { isolatedChecks } from "./checks";
import { runModel } from "./runtime";
import { sha, type Role } from "./contracts";
import type { Ports } from "./workflow";

// The single authorized target is already present in Jira. This command cannot create more Stories.
const issue = "SCRUM-14";
const repo = "matiasbinagora/qa-dashboard-project";
const remote = "https://github.com/" + repo + ".git";
const ref = "qa/" + issue + "-phase5";
const sql = pilotDatabase();

function gh(...args: string[]) {
  return execFileSync("gh", args, { encoding: "utf8", timeout: 30000 }).trim();
}

function repositoryHead() {
  if (
    git(["remote", "get-url", "origin"]) !== remote ||
    gh("api", "user", "--jq", ".login") !== "matiasbinagora"
  )
    throw Error("Unexpected GitHub identity or remote");
  const head = sha.parse(git(["ls-remote", remote, "refs/heads/main"]).split("\t")[0]);
  if (git(["rev-parse", head + "^{commit}"]) !== head)
    throw Error("Fetch main before running the pilot");
  return head;
}

async function publish(base: string, head: string) {
  if (repositoryHead() !== base || git(["rev-parse", head + "^"]) !== base)
    throw Error("Stale test branch");
  const changes = git(["diff", "--name-status", "--no-renames", base, head]).split("\n");
  if (
    changes.some(
      (line) =>
        !/^A\t(tests\/(unit|integration)\/SCRUM-14-ac[1-9]\d*\.test|e2e\/SCRUM-14-ac[1-9]\d*\.spec)\.ts$/.test(
          line,
        ),
    )
  )
    throw Error("Only approved test additions may be published");
  const existing = git(["ls-remote", remote, "refs/heads/" + ref]).split("\t")[0];
  if (existing && existing !== head) throw Error("Remote test branch differs");
  const list = z
    .array(z.object({ url: z.string().url(), headRefOid: sha, state: z.string() }))
    .parse(
      JSON.parse(
        gh(
          "pr",
          "list",
          "--repo",
          repo,
          "--head",
          ref,
          "--state",
          "all",
          "--json",
          "url,headRefOid,state",
        ),
      ),
    );
  if (list.length) {
    if (list.length !== 1 || list[0].headRefOid !== head || list[0].state !== "OPEN")
      throw Error("Review the existing pilot PR");
    return list[0].url;
  }
  if (!existing) git(["push", remote, head + ":refs/heads/" + ref]);
  return gh(
    "pr",
    "create",
    "--repo",
    repo,
    "--base",
    "main",
    "--head",
    ref,
    "--draft",
    "--title",
    "[" + issue + "] Verify title search across matching tasks",
    "--body",
    "Automation pilot for [SCRUM-14](https://binagora-matias.atlassian.net/browse/SCRUM-14).\n\nUnit, integration and Playwright suites passed in isolated Docker containers at `" +
      head +
      "`. Review the test assertions before merging.",
  );
}

async function live() {
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL || !process.env.JIRA_WEBHOOK_SECRET)
    throw Error("Missing OPENAI_API_KEY, OPENAI_MODEL or JIRA_WEBHOOK_SECRET");
  const base = repositoryHead();
  const pilot = await jiraPilot();
  const jira = pilot.scoped(issue);
  const initial = await jira.story();
  const out = "test-results/pilot/" + issue;
  mkdirSync(out, { recursive: true });

  function adapters(run: Run): Ports {
    const save = (name: string, data: unknown) =>
      writeFileSync(out + "/" + run.run_id + "-" + name + ".json", JSON.stringify(data, null, 2));
    const note = async (role: Role, message: string) => {
      const kind = message.startsWith("Review required.") ? "review" : role;
      await once(sql, run, "comment-" + kind, async () => {
        await jira.comment(role, message, "Daymark pilot · " + run.run_id + " · " + kind);
        return true;
      });
    };
    return {
      story: jira.story,
      comment: (_, role, message) => note(role, message),
      refine: async (_, description) => {
        await once(sql, run, "description", async () => {
          await jira.refine(description);
          return true;
        });
      },
      snapshot: async (revision) => {
        const files = await snapshot(revision);
        return Object.fromEntries(
          Object.entries(files).filter(([path]) =>
            [
              "lib/tasks.ts",
              "app/board.tsx",
              "tests/unit/tasks.test.ts",
              "e2e/tasks.spec.ts",
              "tests/integration/store.test.ts",
            ].includes(path),
          ),
        );
      },
      agent: async (job) => {
        const call = await once(sql, run, "model-" + job.role, async () => {
          const start = Date.now();
          const response = await runModel(job);
          const model = process.env.OPENAI_MODEL;
          // Standard public rates per million tokens. Ignore caching discounts and separate tool charges.
          const estimatedUncachedUSD =
            model === "gpt-5.4-mini"
              ? (response.usage.inputTokens * 0.75 + response.usage.outputTokens * 4.5) / 1_000_000
              : null;
          return { ...response, durationMs: Date.now() - start, model, estimatedUncachedUSD };
        });
        save(job.role, {
          usage: call.usage,
          durationMs: call.durationMs,
          model: call.model,
          estimatedUncachedUSD: call.estimatedUncachedUSD,
        });
        console.log(run.run_id, job.role, call.usage, call.durationMs, "ms");
        return call.result;
      },
      branch: (k, b, p) => once(sql, run, "branch", () => branch(k, b, p)),
      checks: async (revision) => {
        const reports = await once(sql, run, "reports", () => isolatedChecks(revision));
        save("checks", { issue, base, revision, reports });
        return reports;
      },
      pullRequest: (_, head) => once(sql, run, "pr", () => publish(base, head)),
      // This pilot ends at human review, including when no additional tests are needed.
      finalRevision: async () => ({ head: repositoryHead(), pullRequest: "pending" }),
      done: async () => {
        throw Error("Manual review required");
      },
    };
  }
  async function processNext() {
    const result = await dispatch(sql, "live", issue, base, adapters);
    console.log(issue, base, result);
    if (result?.outcome === "retry" || result?.outcome === "failed")
      throw Error("Review the failed stage before retrying");
    return result;
  }
  if (initial.status === "To Do") {
    // The admin webhook is off. Replay a creation locally from the verified Jira record.
    Object.assign(process.env, {
      PILOT_DB_HOST: "127.0.0.1",
      PILOT_ISSUE: issue,
      PILOT_MODE: "live",
      PILOT_BOT_IDS: Object.values(pilot.bots).join(","),
    });
    const { POST } = await import("../app/api/jira/webhook/route");
    const body = JSON.stringify({
      webhookEvent: "jira:issue_created",
      issue: {
        key: issue,
        fields: {
          project: { key: initial.project },
          issuetype: { name: initial.type },
          labels: initial.labels,
          status: { name: initial.status },
        },
      },
    });
    const response = await POST(
      new Request("http://localhost/api/jira/webhook", {
        method: "POST",
        body,
        headers: {
          "X-Hub-Signature":
            "sha256=" + createHmac("sha256", process.env.JIRA_WEBHOOK_SECRET).update(body).digest("hex"),
          "X-Atlassian-Webhook-Identifier": "local-replay-" + issue,
        },
      }),
    );
    if (!response.ok) throw Error("Replay rejected");
    await processNext();
  }
  const [product] =
    await sql`select state from pilot_runs where mode='live' and issue=${issue} and action='created'`;
  if (product?.state !== "refined") throw Error("Refinement must complete before handoff");
  const [refinement] = await sql`select value from pilot_effects e join pilot_runs r using(run_id)
    where r.mode='live' and r.issue=${issue} and e.name='model-product'`;
  if (!refinement || refinement.value.data.result.questions.length)
    throw Error("Resolve open product questions before QA");
  // The authorized operator hands off existing code. No synthetic bot event is treated as a human change.
  const [existing] =
    await sql`select state from pilot_runs where mode='live' and issue=${issue} and action='updated'`;
  if (existing && !["queued", "retry"].includes(existing.state)) {
    console.log(issue, "Pilot already processed", existing.state);
    return;
  }
  await jira.handoff();
  await enqueue(
    sql,
    "handoff-" + issue,
    { issue, change: "pilot-handoff", previous: "In Progress", action: "updated" },
    "live",
  );
  await processNext();
}
live()
  .catch((error) => {
    console.error(
      error instanceof Error && error.constructor === Error && !("cmd" in error)
        ? error.message
        : "Pilot stopped. Check the authorized issue, credentials and repository.",
    );
    process.exitCode = 1;
  })
  .finally(() => sql.end());
