import { z } from "zod";
import ts from "typescript";
import {
  assertScope,
  key,
  matrix,
  proposal,
  storyReview,
  blockedProposal,
  sha,
  sourcePath,
  storySchema,
  suite,
  testFile,
  testPaths,
  type Matrix,
  type Proposal,
  type Request,
  type Role,
  type Snapshot,
  type Story,
} from "./contracts";

export type Event =
  | { type: "created" }
  | { type: "verify"; revision: string }
  | { type: "updated"; from: string; to: string; revision?: string };

export type Report = {
  revision: string;
  suite: z.infer<typeof suite>;
  exitCode: number;
  tests: { title: string; status: string; file?: string }[];
};
export interface Ports {
  story: (issue: string) => Promise<Story>;
  agent: (input: Request) => Promise<unknown>;
  ready?: (issue: string, ready: boolean) => Promise<void>;
  comment: (issue: string, role: Role, message: string) => Promise<void>;
  snapshot: (revision: string) => Promise<Snapshot>;
  // A branch contains only the approved new test files, based on the requested commit.
  branch: (issue: string, base: string, changes: Proposal) => Promise<string>;
  pullRequest: (issue: string, head: string) => Promise<string>;
  checks: (revision: string) => Promise<Report[]>;
  // Must come from trusted repository state, never from the model or Story.
  finalRevision: (
    issue: string,
  ) => Promise<{ head: string; pullRequest: "none" | "pending" | "merged" | "closed" }>;
  done: (issue: string) => Promise<void>;
}

export function checkMatrix(story: Story, analysis: Matrix, files: Snapshot) {
  const seen = new Set<string>();
  for (const row of analysis.rows) {
    const id = row.criterion + ":" + row.suite;
    if (!story.criteria[row.criterion - 1] || seen.has(id)) throw Error("Invalid coverage mapping");
    seen.add(id);
    if (
      row.status === "covered" &&
      !Object.entries(files).some(
        ([path, src]) =>
          path.startsWith(testPaths[row.suite]) &&
          /\.(spec|test)\.ts$/.test(path) &&
          src.includes(row.scenario),
      )
    )
      throw Error("Coverage references an unknown test");
  }
  if (story.criteria.some((_, i) => !analysis.rows.some((row) => row.criterion === i + 1))) {
    throw Error("Incomplete coverage mapping");
  }
}

// Validate the registration itself. A matching string in a comment is insufficient.
// This is a shape check. Test execution still requires an isolated runner.
function hasTest(source: string, title: string) {
  const file = ts.createSourceFile("test.ts", source, ts.ScriptTarget.Latest);
  const registrations = file.statements
    .filter(ts.isExpressionStatement)
    .map((node) => node.expression)
    .filter(ts.isCallExpression)
    .filter((call) => ts.isIdentifier(call.expression) && ["test", "it"].includes(call.expression.text));
  if (registrations.length !== 1) return false;
  const [name, body] = registrations[0].arguments;
  if (!name || !ts.isStringLiteralLike(name) || name.text !== title || !body) return false;
  if (!ts.isArrowFunction(body) && !ts.isFunctionExpression(body)) return false;
  function containsAssertion(node: ts.Node): boolean {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "expect")
      return true;
    return ts.forEachChild(node, containsAssertionOrContinue) === true;
  }
  function containsAssertionOrContinue(node: ts.Node) {
    return containsAssertion(node) || undefined;
  }
  return containsAssertion(body.body);
}

export function checkPatch(issue: string, gaps: Matrix["rows"], changes: Proposal, files: Snapshot) {
  const expected = new Map(
    gaps.map((row) => [testFile(issue, row.suite, row.criterion), "[" + issue + "] " + row.scenario]),
  );
  if (expected.size === 0) throw Error("No gaps to automate");
  for (const { path, source } of changes.files) {
    const title = expected.get(path);
    if (
      !title ||
      path in files ||
      source.length > 32_000 ||
      !hasTest(source, title) ||
      /\.(?:only|skip|todo|fixme|fail|waitForTimeout)\s*\(/.test(source)
    ) {
      throw Error("Rejected test proposal");
    }
    expected.delete(path);
  }
  if (expected.size) throw Error("Missing proposed tests");
}

export function verify(revision: string, analysis: Matrix, reports: Report[]) {
  if (reports.length !== suite.options.length || analysis.blockers.length || !analysis.rows.length)
    return false;
  return suite.options.every((level) => {
    const report = reports.find((r) => r.suite === level);
    if (
      !report ||
      report.revision !== revision ||
      report.exitCode !== 0 ||
      !report.tests.length ||
      !report.tests.every((t) => t.status === "passed")
    )
      return false;
    return analysis.rows
      .filter((r) => r.suite === level)
      .every((row) => row.status === "covered" && report.tests.some((t) => t.title === row.scenario));
  });
}

export async function handle(authorized: string, event: Event, ports: Ports) {
  const issue = key.parse(authorized);
  const story = storySchema.parse(await ports.story(issue));
  assertScope(story, issue);
  if (event.type === "created" && story.status === "To Do") {
    const result = storyReview.parse(await ports.agent({ role: "product", story }));
    const current = storySchema.parse(await ports.story(issue));
    assertScope(current, issue);
    if (JSON.stringify(current) !== JSON.stringify(story)) return "blocked";
    const ready = result.verdict === "ready" && !result.blockers.length && !!story.criteria.length;
    await ports.ready?.(issue, ready);
    await ports.comment(issue, "product",
      [ready ? "Story review: Ready" : "Story review: Needs work", result.rationale,
        ...result.blockers, ...result.suggestions].join("\n"));
    return "refined";
  }
  if (
    story.status !== "QA AUTOMATION" ||
    event.type === "created" ||
    (event.type === "updated" && (event.from === event.to || event.to !== story.status))
  )
    return "ignored";

  const block = async (message: string) => {
    await ports.comment(issue, "qa", message);
    return "blocked" as const;
  };
  if (!event.revision || !sha.safeParse(event.revision).success || !story.criteria.length) {
    return block("QA blocked. Provide a full commit SHA and explicit acceptance criteria.");
  }
  const revision = event.revision;
  let files: Snapshot;
  try {
    files = Object.fromEntries(
      Object.entries(await ports.snapshot(revision)).filter(([path]) => sourcePath.test(path)),
    );
  } catch {
    return block("QA blocked. Cannot read revision " + revision);
  }
  if (!Object.keys(files).some((path) => /^(app|lib)\//.test(path)))
    return block("QA blocked. Source unavailable.");
  const analysis = matrix.parse(await ports.agent(event.type === "verify"
    ? { role: "qa", story, revision, files, purpose: "coverage" }
    : { role: "qa", story, revision }));
  if (analysis.blockers.length) return block("QA blocked. " + analysis.blockers.join("\n"));
  checkMatrix(story, analysis, files);
  const summary = analysis.rows.map(
    (r) =>
      "AC" + r.criterion + " · " + r.suite + " · " + r.status + " · " + r.scenario + " — " + r.rationale,
  );
  await ports.comment(issue, "qa", [analysis.mode === "plan" ? "QA test plan" : "Coverage at " + revision, ...summary].join("\n"));
  if (analysis.rows.some((r) => r.status === "blocked")) return "blocked";
  const gaps = analysis.rows.filter((r) => r.status === "missing");
  let head = revision;
  if (event.type === "verify" && gaps.length)
    return block("QA blocked. Coverage gaps remain after merge.");
  if (gaps.length) {
    const authored = await ports.agent({ role: "automation", story, revision, files, gaps });
    const blocked = blockedProposal.safeParse(authored);
    if (blocked.success) {
      await ports.comment(issue, "automation", ["Test authoring blocked", ...blocked.data.blockers].join("\n"));
      return "blocked";
    }
    const changes = proposal.parse(authored);
    checkPatch(issue, gaps, changes, files);
    head = sha.parse(await ports.branch(issue, revision, changes));
    if (head === revision) throw Error("Empty branch");
  }
  let reports: Report[];
  try {
    reports = await ports.checks(head);
  } catch {
    return block("QA blocked. Could not collect complete test reports for " + head);
  }
  const expected = analysis.rows.map((r) =>
    r.status === "missing"
      ? { ...r, status: "covered" as const, scenario: "[" + issue + "] " + r.scenario }
      : r,
  );
  const passed = verify(head, { ...analysis, rows: expected }, reports);
  const results = reports.map(
    (r) =>
      r.suite +
      " " +
      r.tests.filter((t) => t.status === "passed").length +
      "/" +
      r.tests.length +
      " passed, exit " +
      r.exitCode,
  );
  await ports.comment(
    issue,
    "automation",
    [
      "Evidence at " + head,
      ...results,
      passed
        ? "All required checks passed."
        : "Blocked. Required checks failed or evidence is incomplete.",
    ].join("\n"),
  );
  if (!passed) return "blocked";
  if (gaps.length) {
    const url = await ports.pullRequest(issue, head);
    await ports.comment(issue, "automation", "Review required. " + url);
    return "review";
  }
  const final = await ports.finalRevision(issue);
  if (
    final.head !== head ||
    (final.pullRequest !== "merged" && (event.type === "verify" || final.pullRequest !== "none"))
  )
    return block("Waiting for merge and verification of the final revision.");
  const current = storySchema.parse(await ports.story(issue));
  assertScope(current, issue);
  if (
    current.summary !== story.summary ||
    current.status !== story.status ||
    current.description !== story.description ||
    JSON.stringify(current.criteria) !== JSON.stringify(story.criteria)
  )
    return "blocked";
  await ports.done(issue);
  return "done";
}
