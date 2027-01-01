import { expect, test, vi } from "vitest";
import { answers, example, fixtureAnswer, fixtureModel } from "../../agents/fixtures";
import { createRoles, execute } from "../../agents/roles";
import { handle, type Ports, type Report } from "../../agents/workflow";
import { parseReport } from "../../agents/checks";

const issue = example.key;
const revision = "a".repeat(40);
const head = "b".repeat(40);
const event = { type: "updated", from: "In Progress", to: "QA AUTOMATION", revision } as const;
const title = "[" + issue + "] " + answers.qa.rows[0].scenario;
function reports(sha: string): Report[] {
  return (["unit", "integration", "e2e"] as const).map((suite) => ({
    suite,
    revision: sha,
    exitCode: 0,
    tests: [{ title: suite === "unit" ? title : "existing", status: "passed" }],
  }));
}
function setup(covered = false) {
  const story = structuredClone(example);
  const matrix = structuredClone(answers.qa);
  const files: Record<string, string> = {
    "lib/tasks.ts": "export const example = 1;",
    ".env": "private",
    "old/app/page.tsx": "legacy",
  };
  if (covered) {
    matrix.rows[0].status = "covered";
    matrix.rows[0].scenario = title;
    files[answers.automation.files[0].path] = answers.automation.files[0].source;
  }
  const agent = vi.fn<Ports["agent"]>((input) =>
    execute(input, fixtureModel(fixtureAnswer(input, { ...answers, qa: matrix }))),
  );
  const ports: Ports = {
    story: async () => story,
    agent,
    comment: vi.fn(async () => {}),
    ready: vi.fn(async () => {}),
    snapshot: async () => files,
    branch: vi.fn(async () => head),
    checks: vi.fn(async (sha) => reports(sha)),
    pullRequest: vi.fn(async () => "fixture:pr"),
    finalRevision: async () => ({ head: revision, pullRequest: "none" as const }),
    done: vi.fn(async () => {}),
  };
  return { story, ports, agent, matrix };
}

test("[SCRUM-90001] product reviews the authorized Story without changing its description", async () => {
  const { story, ports, agent } = setup();
  story.status = "To Do";
  expect(await handle(issue, { type: "created" }, ports)).toBe("refined");
  expect(agent.mock.calls[0][0]).toEqual({ role: "product", story });
  expect(ports.ready).toHaveBeenCalledWith(issue, true);
  expect(story.description).toBe(example.description);
  expect(ports.comment).toHaveBeenCalledWith(issue, "product", expect.any(String));
  expect(ports.branch).not.toHaveBeenCalled();
  expect(ports.done).not.toHaveBeenCalled();
});

test("[SCRUM-90001] roles cannot select unrelated Stories or grant permissions", async () => {
  const { story, ports, agent } = setup();
  const roles = createRoles(fixtureModel({}));
  expect(roles.product.tools).toHaveLength(0);
  expect(roles.qa.tools).toHaveLength(0);
  expect(roles.automation.tools).toHaveLength(0);
  await expect(handle("SCRUM-123", event, ports)).rejects.toThrow();
  story.labels.push("foundation");
  await expect(handle(issue, event, ports)).rejects.toThrow();
  expect(agent).not.toHaveBeenCalled();
});

test("[SCRUM-90001] suppress in-progress and repeated updates and block missing SHAs", async () => {
  const { story, ports, agent } = setup();
  story.status = "In Progress";
  expect(await handle(issue, { ...event, to: story.status, from: "To Do" }, ports)).toBe("ignored");
  story.status = event.to;
  expect(await handle(issue, { ...event, from: event.to }, ports)).toBe("ignored");
  expect(await handle(issue, { ...event, revision: undefined }, ports)).toBe("blocked");
  expect(agent).not.toHaveBeenCalled();
});

test("[SCRUM-90001] ambiguous criteria block test writing", async () => {
  const { matrix, ports, agent } = setup();
  matrix.rows[0].status = "blocked";
  expect(await handle(issue, event, ports)).toBe("blocked");
  expect(agent).toHaveBeenCalledTimes(1);
  expect(ports.branch).not.toHaveBeenCalled();
});

test("[SCRUM-90001] QA plans without source and automation opens a review without closing", async () => {
  const { ports, agent } = setup();
  expect(await handle(issue, event, ports)).toBe("review");
  expect(agent.mock.calls.map(([r]) => r.role)).toEqual(["qa", "automation"]);
  expect(agent.mock.calls[0][0]).toMatchObject({ revision });
  expect(agent.mock.calls[0][0]).not.toHaveProperty("files");
  expect(JSON.stringify(agent.mock.calls)).not.toContain("private");
  expect(JSON.stringify(agent.mock.calls)).not.toContain("legacy");
  expect(ports.branch).toHaveBeenCalledWith(issue, revision, answers.automation);
  expect(ports.checks).toHaveBeenCalledWith(head);
  expect(ports.pullRequest).toHaveBeenCalledWith(issue, head);
  expect(ports.done).not.toHaveBeenCalled();
});

test("[SCRUM-90001] reject traversal, app edits, overwrites and missing Jira keys", async () => {
  for (const path of [
    "../unsafe.ts",
    "app/page.tsx",
    "lib/tasks.ts",
    "e2e/other.spec.ts",
    answers.automation.files[0].path,
  ]) {
    const { ports, agent } = setup();
    agent
      .mockResolvedValueOnce({ ...answers.qa, blockers: [] })
      .mockResolvedValueOnce({ files: [{ path, source: "test('x',()=>expect(1).toBe(1))" }] });
    await expect(handle(issue, event, ports)).rejects.toThrow("Rejected test proposal");
    expect(ports.branch).not.toHaveBeenCalled();
  }
});

test("[SCRUM-90001] existing coverage runs all suites and avoids an empty PR", async () => {
  const { ports, agent } = setup(true);
  ports.finalRevision = async () => ({ head: revision, pullRequest: "merged" });
  expect(await handle(issue, { type: "verify", revision }, ports)).toBe("done");
  expect(agent).toHaveBeenCalledTimes(1);
  expect(ports.pullRequest).not.toHaveBeenCalled();
  expect(ports.done).toHaveBeenCalledWith(issue);
});

test("[SCRUM-90001] process success cannot override failing, missing or stale evidence", async () => {
  for (const reason of ["failure", "missing", "stale", "unmerged", "moved", "empty", "unverified"]) {
    const { ports } = setup(true);
    const results = reports(revision);
    if (reason === "failure")
      results[1] = parseReport(revision, "integration", 0, {
        success: false,
        numFailedTestSuites: 1,
        numFailedTests: 1,
        testResults: [],
      });
    if (reason === "missing") results.pop();
    if (reason === "stale") results[0].revision = head;
    if (reason === "empty") results[1].tests = [];
    if (reason === "unverified") results[0].tests[0].title = "unrelated title";
    ports.checks = async () => results;
    ports.finalRevision = async () => ({
      head: reason === "moved" ? head : revision,
      pullRequest: reason === "unmerged" ? "pending" : "merged",
    });
    expect(await handle(issue, { type: "verify", revision }, ports), reason).toBe("blocked");
    expect(ports.done).not.toHaveBeenCalled();
  }
});

test("[SCRUM-90001] unreadable source and broken check runners leave a blocker", async () => {
  for (const port of ["snapshot", "checks"] as const) {
    const { ports } = setup(true);
    ports[port] = async () => {
      throw Error("sensitive diagnostics");
    };
    expect(await handle(issue, { type: "verify", revision }, ports)).toBe("blocked");
    expect(ports.comment).toHaveBeenLastCalledWith(issue, "qa", expect.stringContaining("blocked"));
    expect(JSON.stringify(vi.mocked(ports.comment).mock.calls)).not.toContain("sensitive diagnostics");
    expect(ports.done).not.toHaveBeenCalled();
  }
});

test("[SCRUM-90001] after review only a verified merge can close the Story", async () => {
  for (const pullRequest of ["none", "pending", "merged", "closed"] as const) {
    const { ports } = setup(true);
    ports.finalRevision = async () => ({ head: revision, pullRequest });
    expect(await handle(issue, { type: "verify", revision }, ports)).toBe(
      pullRequest === "merged" ? "done" : "blocked",
    );
    expect(ports.checks).toHaveBeenCalledWith(revision);
    expect(ports.done).toHaveBeenCalledTimes(pullRequest === "merged" ? 1 : 0);
  }
});

test("[SCRUM-90001] reject omitted criteria, fabricated coverage and extra model commands", async () => {
  const row = answers.qa.rows[0];
  for (const rows of [
    [],
    [row, row],
    [{ ...row, status: "covered" }],
    [{ ...row, transition: "Done" }],
  ]) {
    const { ports, agent } = setup();
    agent.mockResolvedValueOnce({ blockers: [], rows });
    await expect(handle(issue, event, ports)).rejects.toThrow();
    expect(ports.branch).not.toHaveBeenCalled();
    expect(ports.done).not.toHaveBeenCalled();
  }
});

test("[SCRUM-90001] a change to the approved criteria during checks prevents closure", async () => {
  const { story, ports } = setup(true);
  ports.finalRevision = async () => ({ head: revision, pullRequest: "merged" });
  ports.checks = async (sha) => {
    story.criteria.push("New requirement");
    return reports(sha);
  };
  expect(await handle(issue, { type: "verify", revision }, ports)).toBe("blocked");
  expect(ports.done).not.toHaveBeenCalled();
});

test("[SCRUM-90001] inspect nested browser suites and reject missing and retried results", () => {
  const browserReport = {
    stats: { unexpected: 0, skipped: 0, flaky: 0, expected: 1 },
    errors: [],
    suites: [
      {
        specs: [],
        suites: [
          { specs: [{ title, tests: [{ status: "expected", results: [{ status: "passed" }] }] }] },
        ],
      },
    ],
  };
  const read = () => parseReport(revision, "e2e", 0, browserReport).tests;
  expect(read()).toEqual([{ title, status: "passed" }]);
  browserReport.suites[0].suites[0].specs[0].tests[0].results.unshift({ status: "failed" });
  expect(read()[0].status).toBe("failed");
  browserReport.suites = [];
  expect(read()[0].status).toBe("failed");
});

test("[SCRUM-90001] preserve edits made during refinement", async () => {
  const { story, ports, agent } = setup();
  story.status = "To Do";
  agent.mockImplementationOnce(async () => {
    story.description = "A new decision from the product owner";
    return answers.product;
  });
  expect(await handle(issue, { type: "created" }, ports)).toBe("blocked");
  expect(ports.ready).not.toHaveBeenCalled();
  expect(ports.comment).not.toHaveBeenCalled();
});

test("[SCRUM-90001] comments cannot stand in for a registration or an assertion", async () => {
  for (const source of [
    "// " + title + "\ntest('unrelated', () => expect(1).toBe(1))",
    "test('" + title + "', () => { /* expect(1).toBe(1) */ })",
    answers.automation.files[0].source.replace("test(", "test.skip("),
  ]) {
    const { ports, agent } = setup();
    agent.mockResolvedValueOnce({ ...answers.qa, blockers: [] }).mockResolvedValueOnce({
      files: [{ ...answers.automation.files[0], source }],
    });
    await expect(handle(issue, event, ports)).rejects.toThrow("Rejected test proposal");
    expect(ports.branch).not.toHaveBeenCalled();
  }
});
