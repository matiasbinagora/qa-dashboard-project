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
import { titleProbe } from "./title-probe";
import { coverageSchema, sha, type Role } from "./contracts";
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
    "--title",
    "[" + issue + "] Verify title search across matching tasks",
    "--body",
    "Automation pilot for [SCRUM-14](https://binagora-matias.atlassian.net/browse/SCRUM-14).\n\nUnit, integration and Playwright suites passed in isolated Docker containers at `" +
      head +
      "`. In a disposable copy, the new test failed when the filter discarded later matches sharing a title. Both existing task tests passed against that defect. Review the assertions before merging.",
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
        const body =
          role === "qa" && message.startsWith("Coverage at")
            ? "Updated AC1 assessment. The two existing task unit tests passed even when a temporary copy dropped the second task sharing a title. This supersedes the earlier coverage assessment.\n" +
              message
            : message;
        await jira.comment(role, body, "Daymark pilot · " + run.run_id + " · " + kind);
        return true;
      });
    };
    return {
      story: jira.story,
      comment: (_, role, message) => note(role, message),
      ready: async (_, ready) => {
        await once(sql, run, "readiness", async () => {
          await jira.ready(ready);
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
        const stage = job.role === "product" ? "story-review" : job.role;
        const call = await once(sql, run, "model-" + stage, async () => {
          const start = Date.now();
          let input: typeof job = job.role === "qa" ? { ...job, level: "unit" } : job;
          if (job.role === "qa" && job.purpose === "coverage") {
            const probe = await titleProbe(job.revision);
            save("mutation-before", probe);
            if (probe.exitCode !== 0 || probe.tests.some((t) => t.status !== "passed"))
              throw Error("Reassess mutation baseline");
            input = {
              ...job,
              level: "unit",
              mutationEvidence:
                "Both existing task unit tests still pass when visibleTasks is deliberately broken to discard the second match sharing the same title. This violates AC1. Assess the full scenario, including open and completed matches, order, trim, case and exclusion of unrelated tasks.",
            };
          }
          const response = await runModel(input);
          const model = process.env.OPENAI_MODEL;
          // Standard public rates per million tokens. Ignore caching discounts and separate tool charges.
          const estimatedUncachedUSD =
            model === "gpt-5.4-mini"
              ? (response.usage.inputTokens * 0.75 + response.usage.outputTokens * 4.5) / 1_000_000
              : null;
          return { ...response, storyDescription: job.story.description, durationMs: Date.now() - start, model, estimatedUncachedUSD };
        });
        save(stage, {
          usage: call.usage,
          durationMs: call.durationMs,
          model: call.model,
          estimatedUncachedUSD: call.estimatedUncachedUSD,
        });
        console.log(run.run_id, job.role, call.usage, call.durationMs, "ms");
        if (
          job.role === "qa" &&
          coverageSchema("unit")
            .parse(call.result)
            .rows.some((row) => row.status === "covered")
        )
          throw Error("Coverage contradicts the surviving duplicate-title mutation");
        return call.result;
      },
      branch: (k, b, p) => once(sql, run, "branch", () => branch(k, b, p)),
      checks: async (revision) => {
        const reports = await once(sql, run, "reports", () => isolatedChecks(revision));
        save("checks", { issue, base, revision, reports });
        return reports;
      },
      pullRequest: (_, head) =>
        once(sql, run, "pr", async () => {
          const probe = await titleProbe(head);
          save("mutation-after", probe);
          if (
            probe.exitCode !== 1 ||
            !probe.tests.some((t) => t.status === "failed" && t.title.startsWith("[" + issue + "] "))
          )
            throw Error("Proposed test missed the regression");
          return publish(base, head);
        }),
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
  if (product?.state !== "refined") throw Error("Story review must complete before handoff");
  const [review] = await sql`select e.value->'data'->'result' as result
    from pilot_effects e join pilot_runs r using(run_id) where r.mode='live' and r.issue=${issue}
    and e.name in ('model-story-review','model-product-v2')
    order by (e.name='model-story-review') desc limit 1`;
  const result = review?.result;
  if (!result || (result.verdict ? result.verdict !== "ready" || result.blockers.length : result.questions.length))
    throw Error("Resolve open product questions before QA");
  // The authorized operator hands off existing code. No synthetic bot event is treated as a human change.
  const [existing] =
    await sql`select state,change_id from pilot_runs where mode='live' and issue=${issue} and action='updated' order by seq desc limit 1`;
  // A new handoff requires an explicit operator action. Preserve the earlier blocked assessment.
  const reassess =
    process.argv.includes("--reassess-unit") &&
    ["pilot-handoff", "pilot-unit"].includes(existing?.change_id) &&
    existing.state === "blocked" &&
    initial.status === "QA AUTOMATION";
  const change = reassess || !existing ? "pilot-title-probe" : existing.change_id;

  if (existing && !reassess && !["queued", "retry"].includes(existing.state)) {
    console.log(issue, "Pilot already processed", existing.state);
    return;
  }
  await jira.handoff();
  await enqueue(
    sql,
    change + "-" + issue,
    { issue, change, previous: "In Progress", action: "updated" },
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
