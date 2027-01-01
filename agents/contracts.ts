import { z } from "zod";

export const key = z.string().regex(/^SCRUM-[1-9]\d*$/);
export const sha = z.string().regex(/^[0-9a-f]{40}$/);
const text = z.string().trim().min(1);
export const suite = z.enum(["unit", "integration", "e2e"]);
export const storySchema = z.object({
  key,
  project: z.literal("SCRUM"),
  type: z.literal("Story"),
  labels: z.array(z.string()),
  status: z.string(),
  summary: text,
  description: z.string(),
  comments: z.array(z.string()),
  criteria: z.array(text),
  references: z.array(z.object({ reference: text, evidence: text })).optional(),
});
export type Story = z.infer<typeof storySchema>;
export const refinement = z.strictObject({
  description: text,
  questions: z.array(text),
});
export const storyReview = z.strictObject({
  verdict: z.enum(["ready", "needs-work"]),
  rationale: text,
  blockers: z.array(text),
  suggestions: z.array(text),
});
export type StoryReview = z.infer<typeof storyReview>;
export const productReport = z.union([storyReview, refinement]);

const scenarioCase = z.strictObject({ given: text, when: text, then: text });
const coverageRow = z.strictObject({
  criterion: z.number().int().positive(),
  suite,
  status: z.enum(["covered", "missing", "blocked"]),
  rationale: text,
  scenario: text,
});
export const matrix = z.strictObject({
  blockers: z.array(text),
  mode: z.literal("plan").optional(),
  rows: z.array(coverageRow.extend({ cases: z.array(scenarioCase).optional() })),
});
export type Matrix = z.infer<typeof matrix>;

export function coverageSchema(level?: z.infer<typeof suite>) {
  return level ? matrix.extend({ rows: z.array(matrix.shape.rows.element.extend({ suite: z.enum([level]) })) }) : matrix;
}

// The coverage adapter remains available for verification against merged code.
export function qaOutputSchema(level?: z.infer<typeof suite>) {
  return z.strictObject({ rows: z.array(level ? coverageRow.extend({ suite: z.enum([level]) }) : coverageRow) });
}

export function plannerOutputSchema(level?: z.infer<typeof suite>) {
  return z.strictObject({ rows: z.array(coverageRow.extend({
    suite: level ? z.enum([level]) : suite,
    status: z.enum(["planned", "needs-clarification"]),
    cases: z.array(scenarioCase),
  })) });
}

export const proposal = z.strictObject({
  files: z.array(z.strictObject({ path: text, source: text })),
});
export const authorDraft = proposal.extend({ blockers: z.array(text) });
export const blockedProposal = authorDraft.extend({
  blockers: authorDraft.shape.blockers.min(1), files: proposal.shape.files.length(0),
});
export type Proposal = z.infer<typeof proposal>;
export type Snapshot = Record<string, string>;
export const sourcePath =
  /^(app|lib|tests\/unit|tests\/integration|e2e)\/(?:[\w-]+\/)*[\w-]+(?:\.(?:test|spec))?\.(?:ts|tsx|mjs|css)$/;
export const testPaths = {
  unit: "tests/unit/",
  integration: "tests/integration/",
  e2e: "e2e/",
} as const;
export function testFile(issue: string, level: z.infer<typeof suite>, criterion: number) {
  return testPaths[level] + issue + "-ac" + criterion + (level === "e2e" ? ".spec.ts" : ".test.ts");
}

export const request = z.discriminatedUnion("role", [
  z.object({ role: z.literal("product"), story: storySchema }),
  z.object({
    role: z.literal("qa"),
    level: suite.optional(),
    purpose: z.literal("coverage").optional(),
    mutationEvidence: text.optional(),
    story: storySchema,
    revision: sha,
    files: z.record(z.string().regex(sourcePath), z.string()).optional(),
  }),
  z.object({
    role: z.literal("automation"),
    story: storySchema,
    revision: sha,
    files: z.record(z.string().regex(sourcePath), z.string()),
    gaps: matrix.shape.rows,
    repair: z.object({
      previous: proposal,
      failedSuites: z.array(suite).min(1),
      resetScript: text,
    }).optional(),
  }),
]);
export type Request = z.infer<typeof request>;
export type Role = Request["role"];
export function assertScope(story: Story, authorized: string) {
  if (
    story.key !== key.parse(authorized) ||
    !story.labels.includes("agent-pilot") ||
    story.labels.includes("foundation")
  )
    throw Error("Story outside the authorized pilot scope");
}
