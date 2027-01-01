import { z } from "zod";
import { assertScope, key, matrix, productReport, storyReview, sha, type StoryReview } from "../../agents/contracts";
import { reviewJira, type ScopedJiraBot } from "../../agents/jira";
import { dockerAgent } from "../../agents/runtime";
import type { ArtifactLink, BotComment } from "../../agents/jira-format";
import { replyLink, revisionLink } from "./artifact-links";
import { assess, digest, hash, work } from "./protocol";
import type { QaNoticeState } from "./jira-events";

const terminalJob = work.extend({
  state: z.enum(["completed", "blocked"]),
  reportHash: hash,
  taskArn: z.string().min(1),
});
const qaReportMarker = (id: string) => "Daymark qa report " + id;

const qaNotices = {
  pending: { phase: "queued", title: "QA queued", detail: "The QA review is waiting for a launch." },
  running: { phase: "running", title: "QA in progress", detail: "The QA Planner is preparing test scenarios from the Story." },
  failed: { phase: "finished", title: "QA review failed", detail: "The run ended without a test plan." },
} as const;

export async function syncQaNotice(
  issue: string,
  id: string,
  state: QaNoticeState,
  record: unknown,
  bot: ScopedJiraBot,
) {
  const job = work.extend({ state: z.literal(state), revision: sha, snapshotHash: hash }).parse(record);
  assertScope(job.story, key.parse(issue));
  if (job.id !== hash.parse(id) || job.issue !== issue || job.role !== "qa" || job.story.status !== "QA AUTOMATION")
    throw Error("Unexpected QA notice identity");
  const notice = qaNotices[state];
  const jira = await reviewJira(job.story, "qa", bot);
  await jira.qaComment({
    title: notice.title,
    sections: [{ items: [notice.detail] }],
    links: [revisionLink(job.revision)],
  }, qaReportMarker(id), notice.phase);
}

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
  const marker = role === "qa" ? qaReportMarker(job.id) : "Daymark product report " + job.id;
  const story = job.story;
  if (role === "product") {
    if (job.id !== digest(issue + "/" + (job.reviewChange ?? "created")) || job.revision || job.snapshotHash)
      throw Error("Expected a Story Reviewer job");
    return { role, story, marker, review: productReport.parse(result) } as const;
  }
  const report = matrix.parse(result);
  const lines = report.rows.flatMap(row => {
    const status = report.mode === "plan" && row.status === "missing" ? "planned" : row.status;
    const line = "AC" + row.criterion + " · " + row.suite + " · " + status + " — " +
      (report.mode === "plan" ? row.scenario + ". " : "") + row.rationale;
    return [line, ...(row.cases ?? []).map(test =>
      "Given " + test.given + ", when " + test.when + ", then " + test.then)];
  });
  const revision = sha.parse(job.revision);
  const message: BotComment = {
    title: report.mode === "plan"
      ? (state === "blocked" ? "QA test plan needs clarification" : "QA test plan")
      : (state === "blocked" ? "QA review blocked" : "QA coverage review"),
    sections: [
      { heading: report.mode === "plan" ? "Planned scenarios" : "Acceptance criteria and coverage", items: lines },
      { heading: "Blockers", items: report.blockers },
    ],
    links: [revisionLink(revision)],
  };
  return { role, story, marker, message, state } as const;
}

function reviewComment(review: StoryReview, links: ArtifactLink[]): BotComment {
  return {
    title: review.verdict === "ready" ? "Story review: Ready" : "Story review: Needs work",
    sections: [
      { items: [review.rationale] },
      { heading: "Blocking questions", items: review.blockers, ordered: true },
      { heading: "Optional improvements", items: review.suggestions },
    ],
    links,
  };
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
    await jira.qaComment({...report.message, links: [...report.message.links ?? [], ...artifacts]}, report.marker, "finished");
  } else {
    if (!("verdict" in report.review)) throw Error("Historical refinement reports are read-only");
    if (options.reply && options.bot) throw Error("Replies require an explicit operator");
    const jira = await reviewJira(report.story, "product", options.bot);
    const marker = options.reply ? report.marker + " reply " + options.reply : report.marker;
    if (await jira.posted(marker)) return { issue, role, state: "published" };
    let review = report.review;
    if (options.reply) {
      if (!(await jira.posted(report.marker)) || !(await jira.current()))
        throw Error("Expected the current Story and its published review");
      const answer = await jira.reply(options.reply);
      review = storyReview.parse(await dockerAgent({
        role: "product",
        story: { ...report.story, comments: [
          ...report.story.comments, ...review.blockers, "Human reply: " + answer.text,
        ] },
      }));
      const latest = await jira.reply(options.reply);
      if (latest.updated !== answer.updated || latest.text !== answer.text || !(await options.current()))
        throw Error("Review inputs changed");
      artifacts.push(replyLink(issue, options.reply));
    }
    const ready = review.verdict === "ready" && !review.blockers.length && !!report.story.criteria.length;
    await jira.publishStoryReview(ready, reviewComment({ ...review, verdict: ready ? "ready" : "needs-work" }, artifacts), marker);
  }
  return { issue, role, state: "published" };
}
