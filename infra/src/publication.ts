import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  assertScope,
  key,
  matrix,
  proposal,
  sha,
  suite,
  type Proposal,
  type Snapshot,
} from "../../agents/contracts";
import { checkMatrix, checkPatch, verify, type Report } from "../../agents/workflow";
import { assess, digest, hash, work } from "./protocol";

const completed = work.extend({
  state: z.literal("completed"),
  revision: sha,
  snapshotHash: hash,
  taskArn: z.string().min(1),
  reportHash: hash,
});
type Evidence = { record: unknown; body: string };

function validate(evidence: Evidence, issue: string, id: string, role: "qa" | "automation") {
  const job = completed.parse(evidence.record);
  assertScope(job.story, issue);
  if (
    job.issue !== issue ||
    job.id !== id ||
    job.role !== role ||
    job.story.status !== "QA AUTOMATION" ||
    digest(evidence.body) !== job.reportHash
  )
    throw Error("Unexpected job or report digest");
  const decision = assess(job, evidence.body);
  if (decision.state !== "completed") throw Error("Blocked report");
  return { job, decision, result: JSON.parse(evidence.body).result as unknown };
}

export function assessPair(issue: string, qaId: string, files: Snapshot, qa: Evidence, automation: Evidence) {
  const { job, decision, result } = validate(qa, key.parse(issue), hash.parse(qaId), "qa");
  const { revision, story } = job;
  if (digest(JSON.stringify({ revision, files })) !== job.snapshotHash) throw Error("Git snapshot mismatch");
  const analysis = matrix.parse(result);
  checkMatrix(story, analysis, files);
  if (!decision.next?.gaps?.length) throw Error("No authorized gaps");
  const next = validate(automation, issue, decision.next.id, "automation");
  if (!isDeepStrictEqual(work.parse(next.job), decision.next)) throw Error("Automation input mismatch");
  const changes = proposal.parse(next.result);
  checkPatch(issue, decision.next.gaps, changes, files);
  return { issue, revision, story, files, analysis, gaps: decision.next.gaps, changes };
}

type Pair = ReturnType<typeof assessPair>;
type Failure = { previous: Proposal; failedSuites: z.infer<typeof suite>[] };
export interface ReviewPorts {
  current(stage: "before checks" | "after checks"): Promise<boolean>;
  candidate(changes: Proposal): Promise<string>;
  checks(head: string): Promise<Report[]>;
  repair?(feedback: Failure): Promise<unknown>;
  publish(head: string, summary: string): Promise<string>;
  comment(message: string, publication?: { url: string; summary: string }): Promise<void>;
}

export async function review(pair: Pair, ports: ReviewPorts, publish = false) {
  const { issue, revision, analysis, gaps, files } = pair;
  const expected = {
    blockers: analysis.blockers,
    rows: analysis.rows.map((row) =>
      row.status === "missing"
        ? { ...row, status: "covered" as const, scenario: "[" + issue + "] " + row.scenario }
        : row,
    ),
  };
  let changes = pair.changes;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (!(await ports.current("before checks"))) return { state: "blocked", reason: "stale input" };
    checkPatch(issue, gaps, changes, files);
    const head = sha.parse(await ports.candidate(changes));
    if (head === revision) throw Error("Expected a new test commit");
    const reports = await ports.checks(head);
    if (
      reports.length !== suite.options.length ||
      suite.options.some(
        (level) => !reports.some((r) => r.suite === level && r.revision === head && r.tests.length),
      )
    )
      return { state: "blocked", reason: "invalid check evidence", head };
    const summary = reports
      .map(
        (r) =>
          r.suite +
          " " +
          r.tests.filter((t) => t.status === "passed").length +
          "/" +
          r.tests.length +
          " passed, exit " +
          r.exitCode,
      )
      .join("\n");
    if (!(await ports.current("after checks"))) return { state: "blocked", reason: "stale input", head };
    if (verify(head, expected, reports)) {
      if (!publish) return { state: "verified", head, summary, attempt };
      const url = await ports.publish(head, summary);
      await ports.comment("Test proposal ready for review", { url, summary });
      return { state: "review", head, summary, attempt, url };
    }

    // Never pass arbitrary test output, logs or credentials to the repair model.
    const failedSuites = reports
      .filter((r) =>
        r.tests.some(
          (t) =>
            t.status === "failed" &&
            gaps.some((g) => g.suite === r.suite && t.title === "[" + issue + "] " + g.scenario),
        ),
      )
      .map((r) => r.suite);
    if (attempt === 1 && ports.repair && failedSuites.length) {
      const repaired = proposal.parse(await ports.repair({ previous: changes, failedSuites }));
      if (!isDeepStrictEqual(repaired, changes)) {
        changes = repaired;
        continue;
      }
    }
    if (publish) await ports.comment(["Test proposal blocked. No PR opened.", summary].join("\n"));
    return { state: "blocked", reason: "checks failed", head, summary, attempt };
  }
  throw Error("Unexpected review state");
}
