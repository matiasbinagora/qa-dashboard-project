import { z } from "zod";
import { matrix, sha, type Matrix, type Story } from "./contracts";
import type { Report } from "./workflow";

export const repo = "matiasbinagora/qa-dashboard-project";
export const issue = "SCRUM-14";
export const target = "qa/" + issue + "-phase5";

export function mergedRevision(input: unknown, reviewed: string, url: string) {
  const pr = z
    .object({
      html_url: z.literal(url),
      merged: z.literal(true),
      state: z.literal("closed"),
      merge_commit_sha: sha,
      head: z.object({ ref: z.literal(target), sha: z.literal(sha.parse(reviewed)) }),
      base: z.object({ ref: z.literal("main"), repo: z.object({ full_name: z.literal(repo) }) }),
    })
    .parse(input);
  return pr.merge_commit_sha;
}

// Recheck the previously approved gap against an actual failing mutation. Model output alone cannot close it.
export function verifiedCoverage(
  story: Story,
  description: string,
  prior: unknown,
  probe: Report,
  revision: string,
): Matrix {
  const analysis = matrix.parse(prior);
  const row = analysis.rows[0];
  if (
    story.key !== issue ||
    story.status !== "QA AUTOMATION" ||
    story.description !== description ||
    story.criteria.length !== 1 ||
    analysis.blockers.length ||
    analysis.rows.length !== 1 ||
    row.criterion !== 1 ||
    row.suite !== "unit" ||
    row.status !== "missing"
  )
    throw Error("Unverified scope");
  const scenario = "[" + issue + "] " + row.scenario;
  if (
    probe.revision !== revision ||
    probe.exitCode !== 1 ||
    probe.suite !== "unit" ||
    !probe.tests.some((t) => t.title === scenario && t.status === "failed") ||
    !["SCRUM-10", "SCRUM-13"].every((k) =>
      probe.tests.some((t) => t.title.startsWith("[" + k + "] ") && t.status === "passed"),
    ) ||
    probe.tests.some((t) => t.title !== scenario && t.title !== "Suite" && t.status !== "passed")
  )
    throw Error("Mutation evidence incomplete");
  return {
    blockers: [],
    rows: [
      {
        ...row,
        status: "covered",
        scenario,
        rationale: "The merged test detects the loss of the second matching task.",
      },
    ],
  };
}
