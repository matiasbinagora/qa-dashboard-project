import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sha, suite } from "./contracts";
import type { Report } from "./workflow";

const vitest = z.object({
  success: z.boolean(),
  numFailedTestSuites: z.number(),
  numFailedTests: z.number(),
  testResults: z.array(
    z.object({
      name: z.string().optional(),
      assertionResults: z.array(z.object({ title: z.string(), status: z.string() })),
    }),
  ),
});
const browserSuite = z.object({
  specs: z.array(
    z.object({
      title: z.string(),
      file: z.string().optional(),
      tests: z.array(
        z.object({
          status: z.string(),
          results: z.array(z.object({ status: z.string() })),
        }),
      ),
    }),
  ),
  get suites(): z.ZodOptional<z.ZodArray<typeof browserSuite>> {
    return z.array(browserSuite).optional();
  },
});
const browser = z.object({
  errors: z.array(z.unknown()),
  stats: z.object({
    unexpected: z.number(),
    skipped: z.number(),
    flaky: z.number(),
    expected: z.number(),
  }),
  suites: z.array(browserSuite),
});

function collectBrowserTests(s: z.infer<typeof browserSuite>): Report["tests"] {
  return [
    ...s.specs.flatMap((spec) =>
      spec.tests.map((t) => ({
        title: spec.title,
        status: t.status === "expected" && t.results.length === 1 ? t.results[0].status : "failed",
        ...(t.status === "unexpected" && t.results.length === 1 && t.results[0].status === "failed" && spec.file
          ? { file: "e2e/" + spec.file }
          : {}),
      })),
    ),
    ...(s.suites ?? []).flatMap(collectBrowserTests),
  ];
}

export function parseReport(
  revision: string,
  level: Report["suite"],
  exitCode: number,
  json: unknown,
): Report {
  if (level === "e2e") {
    const r = browser.parse(json);
    const tests = r.suites.flatMap(collectBrowserTests);
    const failures = tests.filter(test => test.status === "failed" && test.file).length;
    if (
      r.errors.length ||
      r.stats.expected !== tests.filter(test => test.status === "passed").length ||
      r.stats.unexpected !== failures ||
      r.stats.expected + failures !== tests.length ||
      r.stats.skipped ||
      r.stats.flaky
    ) {
      tests.push({ title: "Browser suite", status: "failed" });
    }
    return { revision, suite: level, exitCode, tests };
  }
  const r = vitest.parse(json);
  const tests: Report["tests"] = r.testResults.flatMap(({ name, assertionResults }) =>
    assertionResults.map(test => test.status === "failed" && name
      ? { ...test, file: name.replace(/^\/checks\/project\//, "") }
      : test),
  );
  const failed = tests.filter(test => test.status === "failed");
  const failedFiles = new Set(failed.map(test => test.file));
  if (
    failed.some(test => !test.file) ||
    r.numFailedTests !== failed.length ||
    r.numFailedTestSuites !== failedFiles.size ||
    r.success !== (failed.length === 0)
  ) tests.push({ title: "Suite", status: "failed" });
  return { revision, suite: level, exitCode, tests };
}

// No repository mount, inherited credentials, shared database, or external network.
export async function isolatedChecks(revision: string): Promise<Report[]> {
  sha.parse(revision);
  const agentFiles = execFileSync("git", ["ls-tree", "--name-only", revision, "agents"], {
    encoding: "utf8",
  }).trim();
  const archive = execFileSync(
    "git",
    [
      "archive",
      revision,
      "app",
      "lib",
      "public",
      "scripts/reset.mjs",
      "e2e",
      "tests",
      "package.json",
      "tsconfig.json",
      "next.config.ts",
      "playwright.config.ts",
      ...(agentFiles ? ["agents"] : []),
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const db = "daymark-db-" + randomUUID();
  const runner = "daymark-run-" + randomUUID();
  function docker(args: string[], input?: Buffer) {
    return execFileSync("docker", args, {
      input,
      timeout: 180_000,
      maxBuffer: 16 * 1024 * 1024,
      encoding: "utf8",
    });
  }
  const owned: string[] = [];
  try {
    docker([
      "run",
      "-d",
      "--rm",
      "--network",
      "none",
      "--name",
      db,
      "--tmpfs",
      "/var/lib/postgresql/data",
      "-e",
      "POSTGRES_USER=daymark",
      "-e",
      "POSTGRES_PASSWORD=local-demo",
      "postgres:16-alpine",
      "-p",
      "55433",
    ]);
    owned.push(db);
    docker([
      "run",
      "-d",
      "--rm",
      "--network",
      "container:" + db,
      "--name",
      runner,
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--pids-limit=512",
      "--memory=4g",
      "daymark-checks:phase4",
      "sleep",
      "600",
    ]);
    owned.push(runner);
    docker(["exec", "-i", runner, "tar", "-xf", "-"], archive);
    docker(["exec", runner, "cp", "-r", "/checks/node_modules", "node_modules"]);
    docker(["exec", runner, "node_modules/.bin/next", "build"]);
    docker(["exec", db, "pg_isready", "-p", "55433", "-U", "daymark"]);
    const reports: Report[] = [];
    for (const level of suite.options) {
      const path = "/tmp/" + level + ".json";
      const args =
        level === "e2e"
          ? [
              "-e",
              "PLAYWRIGHT_JSON_OUTPUT_FILE=" + path,
              runner,
              "node_modules/.bin/playwright",
              "test",
              "--reporter=json",
            ]
          : [
              runner,
              "node_modules/.bin/vitest",
              "run",
              "tests/" + level,
              // Integration files reset the same database before each test.
              ...(level === "integration" ? ["--no-file-parallelism"] : []),
              "--reporter=json",
              "--outputFile=" + path,
            ];
      const result = spawnSync("docker", ["exec", ...args], {
        timeout: 180_000,
        maxBuffer: 8 * 1024 * 1024,
      });
      if (result.error || result.status === null) throw Error("Test process unavailable");
      const json = JSON.parse(docker(["exec", runner, "cat", path]));
      reports.push(parseReport(revision, level, result.status, json));
    }
    return reports;
  } finally {
    for (const id of owned.reverse()) spawnSync("docker", ["rm", "-f", id], { timeout: 20_000 });
  }
}
