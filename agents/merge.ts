import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { pilotDatabase } from "../lib/pilot";
import { isolatedChecks } from "./checks";
import { sha } from "./contracts";
import { dispatch } from "./dispatch";
import { jiraPilot } from "./jira";
import { issue, repo, mergedRevision, verifiedCoverage } from "./merge-gate";
import { git, snapshot } from "./repository";
import { titleProbe } from "./title-probe";

const sql = pilotDatabase();
const remote = "https://github.com/" + repo + ".git";

async function verifyMerge() {
  const reviews = await sql`select r.run_id,p.value->>'data' as url,b.value->>'data' as head,
      qa.value->'data'->'result' as analysis, qa.value->'data'->>'storyDescription' as description from pilot_runs r
    join pilot_effects p on p.run_id=r.run_id and p.name='pr'
    join pilot_effects b on b.run_id=r.run_id and b.name='branch'
    join pilot_effects qa on qa.run_id=r.run_id and qa.name='model-qa'
    where r.issue=${issue} and r.mode='live' and r.state='review'`;
  const [review] = reviews;
  if (reviews.length !== 1 || !review.url.startsWith("https://github.com/" + repo + "/pull/"))
    throw Error("Expected one recorded review");
  const number = z
    .string()
    .regex(/^[1-9]\d*$/)
    .parse(review.url.split("/").at(-1));
  const [product] = await sql`select e.value->'data'->'result'->>'description' as description
    from pilot_runs r join pilot_effects e using(run_id)
    where r.issue=${issue} and r.mode='live' and r.state='refined' and e.name='model-product-v2'`;
  const description = z.string().min(1).parse(review.description ?? product?.description);
  const readPR = () =>
    JSON.parse(
      execFileSync("gh", ["api", "repos/" + repo + "/pulls/" + number], {
        encoding: "utf8",
        timeout: 20000,
      }),
    );
  const currentHead = () => sha.parse(git(["ls-remote", remote, "refs/heads/main"]).split("\t")[0]);
  let pr = readPR();
  if (pr.state === "open" && process.argv.includes("--watch")) {
    console.log("Waiting for review of", review.url);
    while (pr.state === "open") {
      await delay(30000);
      pr = readPR();
    }
  }
  if (pr.state === "open") {
    console.log("Waiting for review", review.url);
    return;
  }
  const revision = mergedRevision(pr, review.head, review.url);
  const change = "merge-" + revision;
  const [existing] =
    await sql`select state from pilot_runs where issue=${issue} and mode='live' and change_id=${change}`;
  if (existing?.state === "done") {
    console.log(issue, "already verified", revision);
    return;
  }
  if (currentHead() !== revision) throw Error("Main moved. Review the latest revision.");
  if (git(["remote", "get-url", "origin"]) !== remote) throw Error("Unexpected origin");
  if (git(["rev-parse", "origin/main"]) !== revision) git(["fetch", "origin", "main"]);
  if (git(["rev-parse", revision + "^{tree}"]) !== git(["rev-parse", review.head + "^{tree}"]))
    throw Error("Merge changed the reviewed tree");
  const jira = (await jiraPilot()).scoped(issue);
  const initial = await jira.story();
  if (initial.status !== "QA AUTOMATION" || initial.description !== description)
    throw Error("Story changed since review");
  const [receipt] = await sql`insert into pilot_runs(mode,issue,delivery,change_id,action,revision)
     values('live',${issue},${change},${change},'verify',${revision})
     on conflict(mode,issue,change_id) do update set change_id=excluded.change_id returning run_id,state`;
  if (!["queued", "retry"].includes(receipt.state))
    throw Error("Review the earlier verification result");
  const deny = async () => {
    throw Error("Only verification is allowed");
  };
  const dir = "test-results/pilot/" + issue;
  mkdirSync(dir, { recursive: true });
  const result = await dispatch(
    sql,
    "live",
    issue,
    revision,
    (run) => {
      const save = (name: string, data: unknown) =>
        writeFileSync(dir + "/" + run.run_id + "-" + name + ".json", JSON.stringify(data, null, 2));
      return {
        story: jira.story,
        snapshot,
        ready: deny,
        branch: deny,
        pullRequest: deny,
        agent: async (job) => {
          if (job.role !== "qa" || run.action !== "verify") return deny();
          const probe = await titleProbe(revision);
          save("mutation", probe);
          return verifiedCoverage(job.story, description, review.analysis, probe, revision);
        },
        checks: async (head) => {
          if (head !== revision) return deny();
          const reports = await isolatedChecks(revision);
          save("checks", { issue, revision, pr: review.url, reports });
          return reports;
        },
        comment: async (_, role, message) => {
          if (role === "qa" && message.startsWith("Coverage at ")) return;
          const marker = "Daymark post-merge verification · " + run.run_id;
          await jira.comment(role, review.url + "\n" + message, marker);
        },
        finalRevision: async () => ({
          head: currentHead(),
          pullRequest:
            mergedRevision(readPR(), review.head, review.url) === revision ? "merged" : "pending",
        }),
        done: async () => {
          if (currentHead() !== revision) return deny();
          await jira.done(description);
        },
      };
    },
    receipt.run_id,
  );
  console.log(issue, revision, result);
  if (result?.outcome !== "done") throw Error("Closure not confirmed");
}
verifyMerge()
  .catch((e) => {
    console.error(
      e instanceof Error && e.constructor === Error && !("cmd" in e)
        ? e.message
        : "Merge verification failed",
    );
    process.exitCode = 1;
  })
  .finally(() => sql.end());
