import { z } from "zod";
import { assertScope, proposal, sha, type Proposal } from "../../agents/contracts";
import type { ArtifactLink } from "../../agents/jira-format";
import { botLogin, repo } from "./github";
import { digest, hash, objectKey, work } from "./protocol";

const completed = work.extend({
  role: z.literal("automation"), state: z.literal("completed"), revision: sha,
  qaJobId: hash, reportHash: hash, taskArn: z.string().min(1),
});
type CompletedProposal = z.infer<typeof completed>;
type GitHub = (path: string, body?: object, allowMissing?: boolean) => Promise<unknown>;

const refObject = z.object({ object: z.object({ sha }) });
const pullRequest = z.object({
  user: z.object({ login: z.literal(botLogin) }),
  head: z.object({ sha }),
  state: z.enum(["open", "closed"]),
  draft: z.literal(false),
  html_url: z.string().regex(/^https:\/\/github\.com\/matiasbinagora\/qa-dashboard-project\/pull\/\d+$/),
});
const commitMutation = `mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid } }
}`;

export async function readAutomationReport(record: unknown, read: (path: string) => Promise<string>) {
  const job = completed.parse(record);
  assertScope(job.story, job.issue);
  const body = await read(objectKey("reports", job));
  if (digest(body) !== job.reportHash) throw Error("Unexpected Automation report digest");
  const { result: changes } = z.object({
    id: z.literal(job.id), issue: z.literal(job.issue), role: z.literal(job.role),
    revision: z.literal(job.revision), taskArn: z.literal(job.taskArn),
    result: proposal.extend({ files: proposal.shape.files.min(1) }),
  }).parse(JSON.parse(body));

  // The publishing token may write only Story-specific test files through this path.
  const destinations = new RegExp("^(?:(?:tests/unit|tests/integration)/" + job.issue +
    "-ac[1-9]\\d*\\.test|e2e/" + job.issue + "-ac[1-9]\\d*\\.spec)\\.ts$");
  if (changes.files.some(file => !destinations.test(file.path)) ||
      new Set(changes.files.map(file => file.path)).size !== changes.files.length)
    throw Error("Unexpected test file destinations");
  return { job, changes };
}

function plainMarkdown(value: string) {
  return value.replace(/\s+/g, " ").trim().replace(/[&<>@]/g, ch => `&#${ch.charCodeAt(0)};`)
    .replace(/[\\`*_\[\]~]/g, "\\$&");
}

function description(job: CompletedProposal, changes: Proposal, links: ArtifactLink[]) {
  const testCommands = [
    ["tests/unit/", "npm test"],
    ["tests/integration/", "npm run db:test && npm run test:integration"],
    ["e2e/", "npm run db:test && npm run build && npm run test:e2e"],
  ];
  return [
    "## Story", "", plainMarkdown(job.story.summary), "",
    "## Acceptance criteria", "",
    ...job.story.criteria.map((text, index) => `- AC${index + 1} — ${plainMarkdown(text)}`), "",
    "## Proposed scenarios", "",
    ...(job.gaps ?? []).flatMap(gap => [
      `- AC${gap.criterion} · ${gap.suite} — ${plainMarkdown(gap.scenario)}`,
      ...(gap.cases ?? []).map(test =>
        `  - Given ${plainMarkdown(test.given)}, when ${plainMarkdown(test.when)}, then ${plainMarkdown(test.then)}.`),
    ]), "",
    "## Test files", "", ...changes.files.map(file => `- \`${file.path}\``), "",
    "## Manual validation", "",
    "The automatic publisher does not execute the proposed tests. Review the assertions and run the relevant suites before merging.", "",
    ...testCommands.filter(([directory]) => changes.files.some(file => file.path.startsWith(directory)))
      .map(([, command]) => `- \`${command}\``), "",
    "## Evidence", "",
    `- [${job.issue} in Jira](https://binagora-matias.atlassian.net/browse/${job.issue})`,
    ...links.map(link => `- [${link.label}](${link.href})`),
  ].join("\n");
}

export async function publishDirectProposal(
  job: CompletedProposal, changes: Proposal, links: ArtifactLink[], github: GitHub,
) {
  const endpoint = "repos/" + repo;
  const branch = "qa/" + job.issue + "-" + job.qaJobId.slice(0, 16);
  const query = new URLSearchParams({ base: "main", head: repo.split("/")[0] + ":" + branch, state: "all" });
  const existing = z.array(pullRequest).max(1).parse(await github(endpoint + "/pulls?" + query));
  if (existing.length) return existing[0].state === "open" ? existing[0].html_url : undefined;

  const marker = "Daymark proposal " + job.id;
  const ref = await github(endpoint + "/git/ref/heads/" + branch, undefined, true);
  let head = ref ? refObject.parse(ref).object.sha : job.revision;
  if (!ref) await github(endpoint + "/git/refs", { ref: "refs/heads/" + branch, sha: job.revision });

  if (head === job.revision) {
    const result = await github("graphql", { query: commitMutation, variables: { input: {
      branch: { repositoryNameWithOwner: repo, branchName: branch },
      expectedHeadOid: job.revision,
      message: { headline: `[${job.issue}] Propose test coverage`, body: marker },
      fileChanges: { additions: changes.files.map(file => ({
        path: file.path, contents: Buffer.from(file.source + "\n").toString("base64"),
      })) },
    } } });
    const committed = z.object({ data: z.object({ createCommitOnBranch: z.object({ commit: z.object({ oid: sha }) }) }) })
      .safeParse(result);
    if (!committed.success) throw Error("GitHub did not return a commit for the proposal branch");
    head = committed.data.data.createCommitOnBranch.commit.oid;
  } else {
    // Resume a retry only from the bot's commit for this job and original parent.
    const commit = z.object({
      author: z.object({ login: z.literal(botLogin) }),
      commit: z.object({ message: z.string() }),
      parents: z.tuple([z.object({ sha: z.literal(job.revision) })]),
    }).parse(await github(endpoint + "/commits/" + head));
    if (!commit.commit.message.split("\n").includes(marker)) throw Error("Unexpected proposal branch head");
  }

  const pr = pullRequest.parse(await github(endpoint + "/pulls", {
    head: branch, base: "main", draft: false,
    title: `[${job.issue}] Test proposal: ${job.story.summary.replace(/[@\r\n]/g, " ").trim()}`.slice(0, 180),
    body: description(job, changes, links),
  }));
  if (pr.state !== "open" || pr.head.sha !== head) throw Error("Unexpected proposal pull request");
  return pr.html_url;
}
