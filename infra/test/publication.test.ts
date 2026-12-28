import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answers, example } from "../../agents/fixtures";
import { parseReport } from "../../agents/checks";
import { testFile } from "../../agents/contracts";
import { assessPair, publishProposal, review, type ReviewPorts } from "../src/publication";
import { digest } from "../src/protocol";
import { botLogin, openReview, repo } from "../src/github";
import { githubPublisher } from "../src/github-app";
import { githubApi, githubMainHead, installationToken } from "../src/github-auth";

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
        tests: [{ title: suite === "unit" ? title : "existing", status: "passed",
          file: suite === "unit" ? answers.automation.files[0].path : undefined }],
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

test("proposal mode opens a pull request and then links it without testing or repairing", async () => {
  const { ports, events } = setup();
  ports.checks = async () => assert.fail("Proposal mode ran tests");
  ports.repair = async () => assert.fail("Proposal mode ran a repair");
  ports.current = async stage => {
    assert.equal(stage, "before publication");
    return true;
  };
  const comment = ports.comment;
  ports.comment = async (message, publication) => {
    assert.equal(message, "Test proposal ready for manual validation");
    assert.match(publication?.summary ?? "", /not executed/);
    assert.equal(publication?.url, "https://github.com/example/repo/pull/1");
    await comment(message, publication);
  };
  const result = await publishProposal(pair(), ports);
  assert.equal(result.state, "review");
  assert.deepEqual(events, ["PR", "comment"]);
});

test("proposal mode rejects stale inputs and changes outside the approved test files", async () => {
  const { ports, events } = setup();
  ports.current = async () => false;
  assert.equal((await publishProposal(pair(), ports)).state, "blocked");
  const tampered = pair();
  tampered.changes = { files: [{ path: "lib/tasks.ts", source: "Unexpected change" }] };
  await assert.rejects(publishProposal(tampered, ports), /Rejected test proposal/);
  assert.deepEqual(events, []);
});

test("[SCRUM-15] at most one repair and no publication if the second run fails", async () => {
  const { ports, events } = setup();
  const pass = ports.checks;
  ports.checks = async (head) => {
    const reports = await pass(head);
    reports[0].exitCode = 1;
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
    reports[0].exitCode = 1;
    reports[0].tests[0].status = "failed";
    return reports;
  };
  ports.repair = async () => ({ files: [{ path: "lib/tasks.ts", source: "changed" }] });
  await assert.rejects(review(pair(), ports, true), /Rejected test proposal/);
  assert.deepEqual(events, []);
});

test("[SCRUM-15] publish one bot-authored pull request ready for review and reject conflicting publication", async () => {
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
  let author = botLogin;
  const api = async (path: string, body?: object) => {
    const pr = { head: { sha: head }, state: "open", html_url: url, user: { login: author }, draft: false };
    if (path.startsWith("pulls?")) {
      const query = new URLSearchParams(path.slice("pulls?".length));
      assert.equal(query.get("head"), "matiasbinagora:" + branch);
      return created ? [pr] : [];
    }
    assert.equal(path, "pulls");
    const request = body as { draft: boolean; body: string };
    assert.equal(request.draft, false);
    assert.match(request.body, /^## Manual validation required/);
    assert.match(request.body, /Generated tests were not executed/);
    created++;
    return pr;
  };
  const publisher = { api, gitRemote: git };
  const publish = () => openReview(example.key, revision, head, branch,
    "Generated tests were not executed.", git, publisher, [
    {label:"QA report",href:"https://s3.console.aws.amazon.com/s3/object/example"},
  ], "not-run");
  await assert.rejects(openReview(example.key, revision, head, "main", "All passed", git, publisher), /dedicated QA/);
  assert.equal(await publish(), url);
  assert.equal(await publish(), url);
  author = "matiasbinagora";
  await assert.rejects(publish, /Existing PR requires review/);
  remoteHead = "c".repeat(40);
  await assert.rejects(publish, /Remote branch differs/);
  assert.equal(created, 1);
  await assert.rejects(openReview(example.key, revision, head, branch, "All passed",
    args => args[0] === "diff" ? "M\tlib/tasks.ts" : git(args), publisher), /test additions only/);
});

test("[SCRUM-15] publisher requests and checks an installation token limited to this repository", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "github-app-test-"));
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keyFile = join(dir, "test.pem");
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const appId = process.env.QA_GITHUB_APP_ID;
  const keyPath = process.env.QA_GITHUB_APP_KEY_FILE;
  t.after(() => {
    if (appId === undefined) delete process.env.QA_GITHUB_APP_ID;
    else process.env.QA_GITHUB_APP_ID = appId;
    if (keyPath === undefined) delete process.env.QA_GITHUB_APP_KEY_FILE;
    else process.env.QA_GITHUB_APP_KEY_FILE = keyPath;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.QA_GITHUB_APP_ID = "123";
  process.env.QA_GITHUB_APP_KEY_FILE = keyFile;

  const paths: string[] = [];
  const publicationPermissions = { contents: "write", pull_requests: "write" };
  let permissions: Record<string, string> = publicationPermissions;
  let granted = [repo];
  t.mock.method(globalThis, "fetch", async (input: string, options: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.github.com");
    paths.push(url.pathname);
    const authorization = new Headers(options.headers).get("authorization")!;
    if (url.pathname.endsWith("/pulls")) {
      assert.equal(authorization, "Bearer test-installation-token");
      return Response.json([]);
    }
    if (url.pathname.endsWith("/dispatches")) {
      assert.equal(authorization, "Bearer test-installation-token");
      return new Response(null, { status: 204 });
    }
    const [header, payload, signature] = authorization.slice("Bearer ".length).split(".");
    assert.ok(verify("RSA-SHA256", Buffer.from(header + "." + payload), publicKey, Buffer.from(signature, "base64url")));
    assert.equal(JSON.parse(Buffer.from(payload, "base64url").toString()).iss, "123");
    if (url.pathname.endsWith("/installation"))
      return Response.json({ id: 42, app_slug: "cli-qa-agent", target_type: "User", account: { login: "matiasbinagora" } });
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(String(options.body)), { repositories: ["qa-dashboard-project"], permissions });
    return Response.json({
      token: "test-installation-token",
      permissions: { ...permissions, metadata: "read" },
      repositories: granted.map(full_name => ({ full_name })),
    });
  });

  const publisher = await githubPublisher();
  assert.deepEqual(await publisher.api("pulls"), []);
  assert.deepEqual(paths, ["/repos/" + repo + "/installation", "/app/installations/42/access_tokens", "/repos/" + repo + "/pulls"]);
  granted = [repo, "matiasbinagora/another-repo"];
  await assert.rejects(githubPublisher());
  granted = [repo];
  permissions = { actions: "write" };
  const token = await installationToken({
    appId: "123", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  }, { actions: "write" });
  assert.equal(await githubApi(token, "repos/" + repo + "/actions/workflows/automation-review.yml/dispatches", {
    ref: "main", inputs: { issue: "SCRUM-16", qa_job_id: qaId },
  }), undefined);
});

test("[SCRUM-20] a socket failure re-reads the GitHub main ref", async (t) => {
  let calls = 0;
  const latest = "9".repeat(40);
  t.mock.method(globalThis, "fetch", async (input: string, options: RequestInit) => {
    assert.equal(input, "https://api.github.com/repos/" + repo + "/git/ref/heads/main");
    assert.equal(options.method, "GET");
    if (++calls === 1) {
      const cause = Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" });
      throw new TypeError("fetch failed", { cause });
    }
    return Response.json({ object: { sha: latest } });
  });

  assert.equal(await githubMainHead("test-token"), latest);
  assert.equal(calls, 2);
});

test("[SCRUM-20] repeated socket failures exhaust three main-ref attempts", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    const cause = Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" });
    throw new TypeError("fetch failed", { cause });
  });

  await assert.rejects(githubMainHead("test-token"), /GitHub API transport failed/);
  assert.equal(fetch.mock.callCount(), 3);
});

test("[SCRUM-20] a forbidden or invalid main-ref response stops immediately", async (t) => {
  let response = new Response(null, { status: 403 });
  const fetch = t.mock.method(globalThis, "fetch", async () => response);

  await assert.rejects(githubMainHead("test-token"), /HTTP 403/);
  assert.equal(fetch.mock.callCount(), 1);

  response = Response.json({ object: { sha: "invalid" } });
  await assert.rejects(githubMainHead("test-token"));
  assert.equal(fetch.mock.callCount(), 2);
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

test("[SCRUM-21] repair only the failed generated file and preserve passing proposals", async () => {
  const original = pair();
  const integration = { ...original.gaps[0], suite: "integration" } as const;
  const passing = {
    path: testFile(example.key, "integration", integration.criterion),
    source: original.changes.files[0].source,
  };
  original.gaps.push(integration);
  original.analysis.rows.push(integration);
  original.changes.files.push(passing);

  const { ports, events } = setup();
  const run = ports.checks;
  let count = 0;
  ports.checks = async head => {
    const reports = await run(head);
    reports[1].tests = [{ title, status: "passed", file: passing.path }];
    if (++count === 1) {
      reports[0] = parseReport(head, "unit", 1, {
        success: false, numFailedTests: 1, numFailedTestSuites: 1,
        testResults: [{ name: "/checks/project/" + original.changes.files[0].path,
          assertionResults: [{ title, status: "failed" }] }],
      });
    }
    return reports;
  };
  const candidate = ports.candidate;
  ports.candidate = async changes => {
    assert.deepEqual(changes.files[1], passing);
    return candidate(changes);
  };
  ports.repair = async ({ gaps, previous, failedSuites }) => {
    events.push("repair");
    assert.deepEqual(gaps, [gap]);
    assert.deepEqual(previous.files, [original.changes.files[0]]);
    assert.deepEqual(failedSuites, ["unit"]);
    return { files: previous.files.map(file => ({ ...file, source: file.source + "\n// repaired" })) };
  };
  assert.equal((await review(original, ports, true)).state, "review");
  assert.deepEqual(events, ["repair", "PR", "comment"]);
});

test("[SCRUM-21] an existing failure or a suite-level error blocks repair", async () => {
  for (const other of ["existing", "same-title", "suite-error", "missing-file"]) {
    const { ports, events } = setup();
    const run = ports.checks;
    ports.checks = async head => {
      const reports = await run(head);
      const path = answers.automation.files[0].path;
      const failure = { title, status: "failed" };
      reports[0] = parseReport(head, "unit", 1, {
        success: false,
        numFailedTests: other === "existing" || other === "same-title" ? 2 : 1,
        numFailedTestSuites: other === "missing-file" ? 1 : 2,
        testResults: [
          { name: other === "missing-file" ? undefined : "/checks/project/" + path, assertionResults: [failure] },
          { name: "/checks/project/tests/unit/existing.test.ts", assertionResults:
            other === "suite-error" || other === "missing-file" ? [] :
              [{ ...failure, title: other === "same-title" ? title : "existing" }] },
        ],
      });
      return reports;
    };
    ports.repair = async () => { assert.fail("Unexpected repair for " + other); };
    const result = await review(pair(), ports, true);
    assert.equal(result.state, "blocked");
    assert.deepEqual(events, ["comment"]);
  }
});

test("[SCRUM-21] Playwright distinguishes failed tests from incomplete execution", () => {
  const browser = {
    errors: [],
    stats: { expected: 0, unexpected: 1, skipped: 0, flaky: 0 },
    suites: [{ specs: [{ title, file: "SCRUM-21-ac1.spec.ts", tests: [
      { status: "unexpected", results: [{ status: "failed" }] },
    ] }] }],
  };
  assert.deepEqual(parseReport(revision, "e2e", 1, browser).tests, [
    { title, status: "failed", file: "e2e/SCRUM-21-ac1.spec.ts" },
  ]);
  browser.suites[0].specs[0].tests[0].results[0].status = "timedOut";
  const incomplete = parseReport(revision, "e2e", 1, browser).tests;
  assert.equal(incomplete[0].file, undefined);
  assert.ok(incomplete.some(test => test.title === "Browser suite" && test.status === "failed"));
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
