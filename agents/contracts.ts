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
});
export type Story = z.infer<typeof storySchema>;
export const refinement = z.strictObject({
  description: text,
  questions: z.array(text),
});
export const productDraft = refinement.extend({
  criteria: z.array(z.strictObject({ given: text, when: text, then: text })).min(1),
});
export function renderDraft(input: unknown) {
  const { description, criteria, questions } = productDraft.parse(input);
  const lines = criteria.map(({ given, when, then }, index) =>
    ("AC" + (index + 1) + ": Given " + given + ", when " + when + ", then " + then).replace(/\s+/g, " "),
  );
  return refinement.parse({
    description: [description.replace(/\s+/g, " "), ...lines].join("\n"),
    questions,
  });
}
export const matrix = z.strictObject({
  blockers: z.array(text),
  rows: z.array(
    z.strictObject({
      criterion: z.number().int().positive(),
      suite,
      status: z.enum(["covered", "missing", "blocked"]),
      rationale: text,
      // Exact test title for existing coverage, proposed scenario otherwise.
      scenario: text,
    }),
  ),
});
export type Matrix = z.infer<typeof matrix>;

// The trusted dispatcher can narrow analysis to a requested level without skipping regression suites.
export function coverageSchema(level?: z.infer<typeof suite>) {
  if (!level) return matrix;
  return matrix.extend({ rows: z.array(matrix.shape.rows.element.extend({ suite: z.enum([level]) })) });
}

// A model makes one decision per row. Persisted reports retain the existing matrix contract.
export function qaOutputSchema(level?: z.infer<typeof suite>) {
  return coverageSchema(level).pick({ rows: true });
}
export const proposal = z.strictObject({
  files: z.array(z.strictObject({ path: text, source: text })),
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
    mutationEvidence: text.optional(),
    story: storySchema,
    revision: sha,
    files: z.record(z.string().regex(sourcePath), z.string()),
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
