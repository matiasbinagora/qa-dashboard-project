import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  assertScope,
  key,
  matrix,
  proposal,
  productReport,
  blockedProposal,
  sha,
  storySchema,
} from "../../agents/contracts";
import { classify } from "../../lib/pilot";

export const project = "qa-dashboard";
export const objectTags = "Project=" + project;

export const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const roles = ["product", "qa", "automation"] as const;
export const work = z.object({
  id: hash,
  issue: key,
  role: z.enum(roles),
  story: storySchema,
  revision: sha.optional(),
  snapshotHash: hash.optional(),
  gaps: matrix.shape.rows.optional(),
  reviewChange: z.string().regex(/^review-[0-9]{1,32}$/).optional(),
});
export type Work = z.infer<typeof work>;
export type Job = Work & {
  state: "pending" | "launching" | "running" | "completed" | "failed" | "blocked";
  started?: number;
  taskArn?: string;
  taskDefinition?: string;
};
export const objectKey = (kind: "inputs" | "reports", job: Work) =>
  kind + "/" + job.role + "/" + job.id + ".json";
export function valid(raw: Buffer, signature: string, secret: string) {
  return (
    !!secret &&
    /^sha256=[a-f0-9]{64}$/i.test(signature) &&
    timingSafeEqual(createHmac("sha256", secret).update(raw).digest(), Buffer.from(signature.slice(7), "hex"))
  );
}

type Adf = { type?: string; text?: string; content?: Adf[] };
function plain(node: Adf | string | null, depth = 0): string {
  if (depth > 24) throw Error("Invalid description");
  if (!node || typeof node === "string") return node ?? "";
  if (node.type === "hardBreak") return "\n";
  return (
    node.text ?? node.content?.map((n) => plain(n, depth + 1)).join(node.type === "doc" ? "\n" : "") ?? ""
  );
}

export type PilotScope = { ISSUE?: string; REFINEMENT_BY_LABEL?: string; QA_BY_LABEL?: string };

export function pilotEnabled(config: PilotScope) {
  return key.safeParse(config.ISSUE).success ||
    config.REFINEMENT_BY_LABEL === "ON" || config.QA_BY_LABEL === "ON";
}

// Call only for an eligible Jira event or a job bound to that event.
export function pilotAllows(issue: string, role: "product" | "qa", config: PilotScope) {
  const labelMode = role === "product" ? config.REFINEMENT_BY_LABEL : config.QA_BY_LABEL;
  return key.safeParse(issue).success && (config.ISSUE === issue || labelMode === "ON");
}

export function eventJob(data: unknown, config: NodeJS.ProcessEnv): Work | undefined {
  const bots =
    config.BOT_IDS?.split(",")
      .map((id) => id.trim())
      .filter(Boolean) ?? [];
  if (new Set(bots).size !== 3 || bots.length !== 3) throw Error("Configure all three bot identities");
  const { job } = classify(data, bots, true);
  if (!job) return;
  const role = job.action === "created" ? "product" : "qa";
  if (!pilotAllows(job.issue, role, config)) return;
  const { fields } = (
    data as {
      issue: {
        fields: {
          summary: string;
          description: Adf | string;
          labels: string[];
          status: { name: string };
        };
      };
    }
  ).issue;
  const description = plain(fields.description);
  const lines = [...description.matchAll(/^AC(\d+):[ \t]*(.+)$/gim)];
  const story = storySchema.parse({
    key: job.issue,
    project: "SCRUM",
    type: "Story",
    labels: fields.labels,
    summary: fields.summary,
    status: fields.status.name,
    description,
    comments: [],
    criteria: lines.every((m, i) => Number(m[1]) === i + 1) ? lines.map((m) => m[2]) : [],
  });
  assertScope(story, job.issue);
  return work.parse({
    id: digest(job.issue + "/" + job.change),
    issue: job.issue,
    role,
    story,
    ...(job.change.startsWith("review-") ? { reviewChange: job.change } : {}),
    ...(role === "qa"
      ? { revision: sha.parse(config.REVISION), snapshotHash: hash.parse(config.SNAPSHOT_HASH) }
      : {}),
  });
}

export function assess(job: Job, body: string) {
  if (!job.taskArn) throw Error("Unbound task");
  const report = z
    .object({
      taskArn: z.literal(job.taskArn),
      id: z.literal(job.id),
      issue: z.literal(job.issue),
      role: z.literal(job.role),
      revision: z.literal(job.revision ?? null),
      result: z.unknown(),
      usage: z.object({
        inputTokens: z.number().int().nonnegative(),
        outputTokens: z.number().int().nonnegative(),
      }),
    })
    .parse(JSON.parse(body));
  if (job.role === "product") productReport.parse(report.result);
  if (job.role === "automation") {
    if (blockedProposal.safeParse(report.result).success) return { state: "blocked" } as const;
    proposal.extend({ files: proposal.shape.files.min(1) }).parse(report.result);
  }
  if (job.role === "qa") {
    const { rows, blockers } = matrix.parse(report.result);
    if (
      !job.story.criteria.length ||
      blockers.length ||
      rows.some((r) => r.status === "blocked") ||
      job.story.criteria.some((_, i) => !rows.some((r) => r.criterion === i + 1)) ||
      rows.some((r) => !job.story.criteria[r.criterion - 1])
    )
      return { state: "blocked" } as const;
    const gaps = rows.filter((r) => r.status === "missing");
    if (gaps.length)
      return {
        state: "completed",
        next: work.parse({
          ...job,
          id: digest(job.id + "/automation"),
          role: "automation",
          gaps,
        }),
      } as const;
  }
  return { state: "completed" } as const;
}
