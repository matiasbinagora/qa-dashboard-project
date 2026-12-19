import { z } from "zod";
import { sha } from "../../agents/contracts";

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
) {
  const mainHead = () => git(["ls-remote", remote, "refs/heads/main"]).split("\t")[0];
  if (mainHead() !== base || git(["rev-parse", head + "^"]) !== base) throw Error("Stale candidate");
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
  if (!existing) git(["push", remote, head + ":refs/heads/" + ref]);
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
    "Review the assertions before merging. Checked commit " + head + "\n\n" + summary,
  );
}
