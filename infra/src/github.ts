import { z } from "zod";
import { key, sha } from "../../agents/contracts";
import type { ArtifactLink } from "../../agents/jira-format";

export const repo = "matiasbinagora/qa-dashboard-project";
export const remote = "https://github.com/" + repo + ".git";

export function openReview(
  issue: string,
  base: string,
  head: string,
  ref: string,
  summary: string,
  git: (args: string[]) => string,
  gh: (...args: string[]) => string,
  artifacts: ArtifactLink[] = [],
) {
  key.parse(issue);
  sha.parse(base);
  sha.parse(head);
  if (!new RegExp("^qa/" + issue + "-[a-f0-9]{16}$").test(ref))
    throw Error("Expected a dedicated QA pull request branch");
  const mainHead = () => git(["ls-remote", remote, "refs/heads/main"]).split("\t")[0];
  if (mainHead() !== base || git(["rev-parse", head + "^"]) !== base) throw Error("Stale candidate");
  const changed = git(["diff", "--name-status", "--no-renames", base, head]);
  const addition = new RegExp("^A\\t(?:tests/(?:unit|integration)/" + issue +
    "-ac[1-9]\\d*\\.test|e2e/" + issue + "-ac[1-9]\\d*\\.spec)\\.ts$");
  if (!changed || changed.split("\n").some(line => !addition.test(line))) throw Error("Expected test additions only");
  const existing = git(["ls-remote", remote, "refs/heads/" + ref]).split("\t")[0];
  if (existing && existing !== head) throw Error("Remote branch differs from verified SHA");
  const prs = z
    .array(z.object({ headRefOid: sha, state: z.string(), url: z.string().url() }))
    .parse(
      JSON.parse(
        gh(
          "pr",
          "list",
          "--repo",
          repo,
          "--base",
          "main",
          "--head",
          ref,
          "--state",
          "all",
          "--json",
          "headRefOid,state,url",
        ),
      ),
    );
  if (prs.length) {
    if (prs.length !== 1 || prs[0].headRefOid !== head || prs[0].state !== "OPEN" || existing !== head)
      throw Error("Existing PR requires review");
    return prs[0].url;
  }
  if (!existing) git(["push", "--force-with-lease=refs/heads/" + ref + ":", remote, head + ":refs/heads/" + ref]);
  if (mainHead() !== base || git(["ls-remote", remote, "refs/heads/" + ref]).split("\t")[0] !== head)
    throw Error("GitHub refs changed during publication");
  return gh(
    "pr",
    "create",
    "--repo",
    repo,
    "--head",
    ref,
    "--base",
    "main",
    "--draft",
    "--title",
    "[" + issue + "] Review generated test coverage",
    "--body",
    "## Test verification\n\n" + summary.split("\n").map(line => "- " + line).join("\n") +
      "\n\n## Evidence\n\n" +
      [{ label: "Jira Story", href: "https://binagora-matias.atlassian.net/browse/" + issue }, ...artifacts]
        .map(item => "- [" + item.label + "](" + item.href + ")").join("\n") +
      "\n\nReview the assertions before merging.",
  );
}
