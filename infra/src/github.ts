import { z } from "zod";
import { key, sha } from "../../agents/contracts";
import type { ArtifactLink } from "../../agents/jira-format";

export const repo = "matiasbinagora/qa-dashboard-project";
export const remote = "https://github.com/" + repo + ".git";
export const botLogin = "cli-qa-agent[bot]";

const pullRequest = z.object({
  head: z.object({ sha }),
  user: z.object({ login: z.literal(botLogin) }),
  state: z.literal("open"),
  html_url: z.string().regex(/^https:\/\/github\.com\/matiasbinagora\/qa-dashboard-project\/pull\/\d+$/),
});

export async function openReview(
  issue: string,
  base: string,
  head: string,
  ref: string,
  summary: string,
  git: (args: string[]) => string,
  publisher: {
    api: (path: string, body?: object) => Promise<unknown>;
    gitRemote: (args: string[]) => string;
  },
  artifacts: ArtifactLink[] = [],
  validation: "verified" | "not-run" = "verified",
) {
  key.parse(issue);
  sha.parse(base);
  sha.parse(head);
  if (!new RegExp("^qa/" + issue + "-[a-f0-9]{16}$").test(ref))
    throw Error("Expected a dedicated QA pull request branch");
  const readRef = (name: string) => publisher.gitRemote(["ls-remote", remote, "refs/heads/" + name]).split("\t")[0];
  const mainHead = () => readRef("main");
  if (mainHead() !== base || git(["rev-parse", head + "^"]) !== base) throw Error("Stale candidate");
  const changed = git(["diff", "--name-status", "--no-renames", base, head]);
  const addition = new RegExp("^A\\t(?:tests/(?:unit|integration)/" + issue +
    "-ac[1-9]\\d*\\.test|e2e/" + issue + "-ac[1-9]\\d*\\.spec)\\.ts$");
  if (!changed || changed.split("\n").some(line => !addition.test(line))) throw Error("Expected test additions only");
  const existing = readRef(ref);
  if (existing && existing !== head) throw Error("Remote branch differs from the candidate SHA");
  const query = new URLSearchParams({ base: "main", head: repo.split("/")[0] + ":" + ref, state: "all" });
  const prs = z.array(z.unknown()).parse(await publisher.api("pulls?" + query));
  if (prs.length) {
    const pr = pullRequest.safeParse(prs[0]);
    if (prs.length !== 1 || !pr.success || pr.data.head.sha !== head || existing !== head)
      throw Error("Existing PR requires review");
    return pr.data.html_url;
  }
  if (!existing) publisher.gitRemote(["push", "--force-with-lease=refs/heads/" + ref + ":", remote, head + ":refs/heads/" + ref]);
  if (mainHead() !== base || readRef(ref) !== head)
    throw Error("GitHub refs changed during publication");
  const pr = pullRequest.extend({ draft: z.literal(false) }).parse(await publisher.api("pulls", {
    head: ref,
    base: "main",
    draft: false,
    title: "[" + issue + "] Review generated test coverage",
    body: (validation === "not-run" ? "## Manual validation required\n\n" : "## Test verification\n\n") +
      summary.split("\n").map(line => "- " + line).join("\n") +
      "\n\n## Evidence\n\n" +
      [{ label: "Jira Story", href: "https://binagora-matias.atlassian.net/browse/" + issue }, ...artifacts]
        .map(item => "- [" + item.label + "](" + item.href + ")").join("\n") +
      "\n\nReview the assertions before merging.",
  }));
  if (pr.head.sha !== head) throw Error("Pull request head differs from the candidate SHA");
  return pr.html_url;
}
