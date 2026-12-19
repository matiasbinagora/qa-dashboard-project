import { z } from "zod";
import { assertScope, key, matrix, refinement, sha } from "../../agents/contracts";
import { reviewJira, type ScopedJiraBot } from "../../agents/jira";
import { dockerAgent } from "../../agents/runtime";
import type { ArtifactLink, BotComment } from "../../agents/jira-format";
import { replyLink, revisionLink } from "./artifact-links";
import { assess, digest, hash, work } from "./protocol";

const terminalJob = work.extend({
  state: z.enum(["completed", "blocked"]),
  reportHash: hash,
  taskArn: z.string().min(1),
});

export function jiraReport(
  issue: string,
  id: string,
  role: "product" | "qa",
  evidence: { record: unknown; body: string },
) {
  const job = terminalJob.parse(evidence.record);
  assertScope(job.story, key.parse(issue));
  if (
    job.issue !== issue ||
    job.id !== hash.parse(id) ||
    job.role !== role ||
    digest(evidence.body) !== job.reportHash ||
    job.story.status !== (role === "product" ? "To Do" : "QA AUTOMATION")
  ) throw Error("Unexpected Jira report identity or digest");

  const { state } = assess(job, evidence.body);
  if (job.state !== state) throw Error("Report and journal outcomes differ");
  const { result } = JSON.parse(evidence.body);
  const marker = "Daymark " + role + " report " + job.id;
  const story = job.story;
  if (role === "product") {
    if (job.id !== digest(issue + "/created") || job.revision || job.snapshotHash)
      throw Error("Expected the refinement creation job");
    return { role, story, marker, draft: refinement.parse(result) } as const;
  }
  const report = matrix.parse(result);
  const lines = report.rows.map(r =>
    "AC" + r.criterion + " · " + r.suite + " · " + r.status + " — " + r.rationale);
  const revision = sha.parse(job.revision);
  const message: BotComment = {
    title: state === "blocked" ? "QA review blocked" : "QA coverage review",
    sections: [
      { heading: "Acceptance criteria and coverage", items: lines },
      { heading: "Blockers", items: report.blockers },
    ],
    links: [revisionLink(revision)],
  };
  return { role, story, marker, message, state } as const;
}

function questions(draft: z.infer<typeof refinement>, links: ArtifactLink[], replied = false): BotComment {
  const title = replied ? "Refinement updated after your reply." : "Story refinement published.";
  return draft.questions.length
    ? { title, sections: [{ heading: "Open questions", items: draft.questions, ordered: true }], links }
    : { title, sections: [{ items: ["There are no open questions."] }], links };
}

export async function syncReport(
  issue: string,
  id: string,
  role: "product" | "qa",
  evidence: { record: unknown; body: string },
  options: { publish: boolean; reply?: string; bot?: ScopedJiraBot; artifact?: ArtifactLink; current(): Promise<boolean> },
) {
  const report = jiraReport(issue, id, role, evidence);
  if (!options.publish) return { issue, role, state: "verified" };
  if (!(await options.current())) throw Error("Pilot target changed");
  const artifacts = options.artifact ? [options.artifact] : [];

  if (report.role === "qa") {
    const jira = await reviewJira(report.story, "qa", options.bot);
    await jira.comment({...report.message, links: [...report.message.links ?? [], ...artifacts]}, report.marker);
  } else if (options.reply) {
    if (options.bot) throw Error("Replies require an explicit operator");
    const jira = await reviewJira({ ...report.story, description: report.draft.description }, "product");
    const marker = report.marker + " reply " + options.reply;
    if (await jira.posted(marker)) return { issue, role, state: "published" };
    if (!report.draft.questions.length || !(await jira.posted(report.marker)) || !(await jira.current()))
      throw Error("Expected the current refinement and its published questions");
    const answer = await jira.reply(options.reply);
    const next = refinement.parse(await dockerAgent({
      role: "product",
      story: {
        ...report.story,
        description: report.draft.description,
        comments: ["Previous questions\n" + report.draft.questions.join("\n"), "Human reply\n" + answer.text],
      },
    }));
    await jira.refine(next.description, questions(next, [...artifacts, replyLink(issue, options.reply)], true), marker, async () => {
      if (!(await options.current())) throw Error("Pilot target changed");
      const latest = await jira.reply(options.reply!);
      if (latest.updated !== answer.updated || latest.text !== answer.text)
        throw Error("Reply changed during refinement");
    });
  } else {
    const jira = await reviewJira(report.story, "product", options.bot);
    await jira.refine(report.draft.description, questions(report.draft, artifacts), report.marker);
  }
  return { issue, role, state: "published" };
}
