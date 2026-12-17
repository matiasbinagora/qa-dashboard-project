import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { key, sha, sourcePath, type Proposal, type Snapshot } from "./contracts";

export function git(args: string[], input?: string, index?: string) {
  return execFileSync("git", args, {
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", ...(index ? { GIT_INDEX_FILE: index } : {}) },
    encoding: "utf8",
    input,
    maxBuffer: 4 * 1024 * 1024,
  }).trimEnd();
}

export async function snapshot(revision: string): Promise<Snapshot> {
  sha.parse(revision);
  const paths = git(["ls-tree", "-r", revision, "app", "lib", "tests", "e2e"]);
  const result: Snapshot = {};
  for (const line of paths.split("\n")) {
    const [header, path] = line.split("\t");
    if (header.startsWith("100644 blob ") && sourcePath.test(path))
      result[path] = git(["show", revision + ":" + path]);
  }
  return result;
}

// An alternate index keeps the current checkout and staged files out of the test branch.
export async function branch(issue: string, base: string, changes: Proposal) {
  key.parse(issue);
  sha.parse(base);
  const dir = mkdtempSync(join(tmpdir(), "daymark-index-"));
  const index = join(dir, "index");
  try {
    git(["read-tree", base], undefined, index);
    const expected: string[] = [];
    for (const { path, source } of changes.files) {
      const match = /^(tests\/(unit|integration)|e2e)\/(SCRUM-\d+)-ac[1-9]\d*\.(test|spec)\.ts$/.exec(
        path,
      );
      if (!match || match[3] !== issue || match[4] !== (match[1] === "e2e" ? "spec" : "test"))
        throw Error("Invalid test path");
      const blob = git(["hash-object", "-w", "--stdin"], source + "\n");
      git(["update-index", "--add", "--cacheinfo", "100644," + blob + "," + path], undefined, index);
      expected.push("A\t" + path);
    }
    const tree = git(["write-tree"], undefined, index);
    const actual = git([
      "diff-tree",
      "--no-commit-id",
      "--no-renames",
      "--name-status",
      "-r",
      base,
      tree,
    ]);
    if (!expected.length || actual !== expected.sort().join("\n")) throw Error("Unexpected branch diff");
    const head = sha.parse(
      git(["commit-tree", tree, "-p", base, "-m", "[" + issue + "] Add missing test coverage"]),
    );
    git(["update-ref", "refs/heads/qa/" + issue + "-" + head.slice(0, 12), head, "0".repeat(40)]);
    return head;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
